"""Envio de e-mail do Por Aqui (só o link de definir senha, por enquanto). Resend por HTTP, sem dependência nova."""
from __future__ import annotations

import html as _html
import json
import logging
import urllib.error
import urllib.request

from .config import Settings

log = logging.getLogger("mallway.mail")

# Em testes, os envios ficam aqui em vez de sair para a internet.
SENT_FOR_TESTS: list[dict] = []


def send_password_link(s: Settings, to: str, link: str, first_access: bool) -> None:
    subject = "Crie sua senha do Por Aqui" if first_access else "Redefina sua senha do Por Aqui"
    acao = "criar sua senha" if first_access else "escolher uma nova senha"
    botao = "Criar senha" if first_access else "Redefinir senha"
    ttl = s.password_link_ttl_min
    text = (
        f"Olá,\n\nUse o link abaixo para {acao} no painel do Por Aqui:\n\n{link}\n\n"
        f"O link vale por {ttl} minutos e só funciona uma vez.\n"
        "Se você não pediu isso, ignore este e-mail: nada muda na sua conta.\n\n— Equipe Por Aqui"
    )
    href = _html.escape(link, quote=True)
    body_html = (
        f"<p>Olá,</p><p>Use o botão abaixo para {acao} no painel do <strong>Por Aqui</strong>.</p>"
        f'<p><a href="{href}" style="display:inline-block;background:#1f2328;color:#ffffff;padding:12px 20px;'
        f'border-radius:10px;text-decoration:none;font-weight:600">{botao}</a></p>'
        f'<p style="color:#555555;font-size:13px">O link vale por {ttl} minutos e só funciona uma vez. '
        "Se você não pediu isso, ignore este e-mail: nada muda na sua conta.</p>"
    )
    msg = {"from": s.email_from, "to": [to], "subject": subject, "text": text, "html": body_html}

    if s.env == "test":
        SENT_FOR_TESTS.append({**msg, "link": link})
        return
    if not s.resend_api_key:
        if s.env == "prod":
            log.error("password_link_not_sent reason=no_resend_key")
        else:
            log.warning("DEV: link de senha (sem MALLWAY_RESEND_API_KEY): %s", link)
        return
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps(msg).encode(),
        headers={"Authorization": f"Bearer {s.resend_api_key}", "Content-Type": "application/json", "User-Agent": "poraqui/1"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            log.info("password_link_sent status=%s", r.status)
    except urllib.error.HTTPError as e:
        log.error("password_link_failed status=%s body=%s", e.code, e.read(300).decode(errors="replace"))
    except OSError as e:
        log.error("password_link_failed error=%s", e)
