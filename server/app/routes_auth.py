from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .config import Settings
from .deps import client_ip, current_user, err, get_db, get_settings
from .mailer import send_password_link
from .models import AdminUser, PasswordToken
from .schemas import ChangePasswordIn, LoginIn, PasswordLinkIn, PasswordResetIn, RefreshIn, TokenOut, UserOut
from .security import DUMMY_HASH, create_token, decode_token, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


def _user_out(u: AdminUser) -> UserOut:
    return UserOut(id=u.id, email=u.email, role=u.role, mallId=u.mall_id)


def _tokens(u: AdminUser, s: Settings) -> TokenOut:
    return TokenOut(
        accessToken=create_token(s.secret_key, user_id=u.id, token_version=u.token_version, kind="access", ttl=timedelta(minutes=s.access_ttl_min)),
        refreshToken=create_token(s.secret_key, user_id=u.id, token_version=u.token_version, kind="refresh", ttl=timedelta(days=s.refresh_ttl_days)),
        user=_user_out(u),
    )


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db), s: Settings = Depends(get_settings)) -> TokenOut:
    limiter = request.app.state.limiter
    ip_ok = limiter.allow(f"login:ip:{client_ip(request)}", limit=s.login_max_attempts, window_sec=s.login_window_sec)
    # Limite por e-mail barra tentativa distribuída contra uma conta específica.
    email_ok = limiter.allow(f"login:email:{body.email}", limit=s.login_max_attempts * 2, window_sec=s.login_window_sec)
    if not (ip_ok and email_ok):
        raise err(429, "RATE_LIMITED", "Muitas tentativas. Aguarde um minuto e tente de novo")

    user = db.execute(select(AdminUser).where(AdminUser.email == body.email)).scalar_one_or_none()
    # Sempre executa uma verificação de hash, exista o usuário ou não (mesmo tempo de resposta).
    ok = verify_password(body.password, user.password_hash if user else DUMMY_HASH)
    if not (user and ok and user.is_active):
        raise err(401, "BAD_CREDENTIALS", "E-mail ou senha incorretos")
    return _tokens(user, s)


@router.post("/refresh", response_model=TokenOut)
def refresh(body: RefreshIn, db: Session = Depends(get_db), s: Settings = Depends(get_settings)) -> TokenOut:
    payload = decode_token(s.secret_key, body.refreshToken, kind="refresh")
    user = db.get(AdminUser, int(payload["sub"])) if payload else None
    if user is None or not user.is_active or user.token_version != payload.get("tv"):
        raise err(401, "TOKEN_INVALID", "Sessão expirada. Entre novamente")
    return _tokens(user, s)


@router.get("/me", response_model=UserOut)
def me(user: AdminUser = Depends(current_user)) -> UserOut:
    return _user_out(user)


@router.post("/change-password", response_model=TokenOut)
def change_password(
    body: ChangePasswordIn,
    request: Request,
    user: AdminUser = Depends(current_user),
    db: Session = Depends(get_db),
    s: Settings = Depends(get_settings),
) -> TokenOut:
    """Troca a própria senha. Derruba as outras sessões abertas e devolve tokens novos para esta."""
    if not request.app.state.limiter.allow(f"pwchange:user:{user.id}", limit=s.login_max_attempts, window_sec=s.login_window_sec):
        raise err(429, "RATE_LIMITED", "Muitas tentativas. Aguarde um minuto e tente de novo")
    if not verify_password(body.currentPassword, user.password_hash):
        raise err(400, "BAD_CURRENT_PASSWORD", "A senha atual não confere")
    if body.newPassword == body.currentPassword:
        raise err(400, "SAME_PASSWORD", "A nova senha precisa ser diferente da atual")
    user.password_hash = hash_password(body.newPassword)
    user.token_version += 1
    db.commit()
    return _tokens(user, s)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _aware(dt: datetime) -> datetime:
    # SQLite devolve datetime sem fuso; tudo é gravado em UTC
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.post("/password-link")
def password_link(
    body: PasswordLinkIn,
    request: Request,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
    s: Settings = Depends(get_settings),
) -> dict:
    """Primeiro acesso / esqueci a senha. Resposta idêntica exista o e-mail ou não (não revela quem tem conta)."""
    limiter = request.app.state.limiter
    ip_ok = limiter.allow(f"pwlink:ip:{client_ip(request)}", limit=s.login_max_attempts, window_sec=s.login_window_sec)
    # Por e-mail: no máximo 3 links a cada 15 min, para ninguém encher a caixa de alguém
    email_ok = limiter.allow(f"pwlink:email:{body.email}", limit=3, window_sec=900)
    if not (ip_ok and email_ok):
        raise err(429, "RATE_LIMITED", "Muitas tentativas. Aguarde alguns minutos e tente de novo")

    user = db.execute(select(AdminUser).where(AdminUser.email == body.email)).scalar_one_or_none()
    if user and user.is_active:
        now = datetime.now(timezone.utc)
        # Só o link mais novo vale
        db.execute(
            update(PasswordToken).where(PasswordToken.user_id == user.id, PasswordToken.used_at.is_(None)).values(used_at=now)
        )
        token = secrets.token_urlsafe(32)
        db.add(PasswordToken(user_id=user.id, token_hash=_token_hash(token), expires_at=now + timedelta(minutes=s.password_link_ttl_min)))
        db.commit()
        # No fragmento (#): não vai para log de servidor nem para Referer
        link = f"{s.public_url}/?mode=master#definir-senha={token}"
        first_access = user.password_hash.startswith("!")
        background.add_task(send_password_link, s, user.email, link, first_access)
    return {"ok": True, "message": "Se o e-mail tiver acesso ao painel, enviamos um link para definir a senha. Veja também o spam."}


@router.post("/password-reset", response_model=TokenOut)
def password_reset(body: PasswordResetIn, request: Request, db: Session = Depends(get_db), s: Settings = Depends(get_settings)) -> TokenOut:
    if not request.app.state.limiter.allow(f"pwreset:ip:{client_ip(request)}", limit=s.login_max_attempts * 2, window_sec=s.login_window_sec):
        raise err(429, "RATE_LIMITED", "Muitas tentativas. Aguarde um minuto e tente de novo")
    row = db.execute(select(PasswordToken).where(PasswordToken.token_hash == _token_hash(body.token))).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    user = db.get(AdminUser, row.user_id) if row else None
    if row is None or row.used_at is not None or _aware(row.expires_at) < now or user is None or not user.is_active:
        raise err(400, "LINK_INVALID", "Este link expirou ou já foi usado. Peça um novo na tela de entrar")
    user.password_hash = hash_password(body.newPassword)
    user.token_version += 1
    row.used_at = now
    db.commit()
    return _tokens(user, s)
