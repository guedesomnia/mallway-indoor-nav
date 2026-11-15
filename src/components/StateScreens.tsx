import { useState } from 'react';
import { LogIn, MapPinOff, ScanLine, WifiOff } from 'lucide-react';
import { ApiError } from '../api/http';
import { login } from '../api/session';
import type { MapUnavailableReason } from '../api/mapPackage';
import { Carregando, Marca } from '../ui/kit';

const shell = 'flex min-h-dvh items-center justify-center bg-piso p-6';

export function Splash({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div className={shell}>
      <Carregando texto={label} />
    </div>
  );
}

export function NoMallScreen({ onStaffLogin }: { onStaffLogin: () => void }) {
  return (
    <div className="sobre-escuro flex min-h-dvh flex-col bg-asfalto px-6 pb-8 pt-[calc(env(safe-area-inset-top)+20px)] text-white">
      <Marca tom="escuro" />
      <div className="flex flex-1 flex-col justify-center">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-[12px] bg-faixa text-asfalto">
          <ScanLine size={30} strokeWidth={2.25} />
        </span>
        <h1 className="titulo mt-6 max-w-[14ch] text-[40px]">Leia a placa do shopping</h1>
        <p className="mt-3 max-w-[32ch] text-[16px] text-white/70">
          Aponte a câmera do celular para o QR Code da placa na entrada ou na cancela. O mapa abre sozinho.
        </p>
      </div>
      <button type="button" onClick={onStaffLogin} className="self-start text-[14px] font-medium text-white/50 underline underline-offset-4 hover:text-white/80">
        Acesso da equipe
      </button>
    </div>
  );
}

export function MapErrorScreen({ reason, message, onRetry }: { reason: MapUnavailableReason; message: string; onRetry: () => void }) {
  const Icon = reason === 'offline' ? WifiOff : MapPinOff;
  const canRetry = reason === 'offline' || reason === 'outdated_app' || reason === 'invalid' || reason === 'not_found';
  return (
    <div className={shell}>
      <div className="max-w-sm text-center">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-[12px] bg-trilho text-grafite">
          <Icon size={28} />
        </span>
        <h1 className="titulo mt-5 text-[30px]">{reason === 'offline' ? 'Sem conexão' : 'Mapa indisponível'}</h1>
        <p className="mt-2 text-[15px] text-grafite">{message}</p>
        {canRetry && (
          <button type="button" onClick={onRetry} className="btn btn-asfalto mt-6">
            Tentar de novo
          </button>
        )}
      </div>
    </div>
  );
}

const LOGIN_MESSAGES: Record<string, string> = {
  BAD_CREDENTIALS: 'E-mail ou senha incorretos.',
  RATE_LIMITED: 'Muitas tentativas. Aguarde um minuto e tente de novo.',
  NETWORK: 'Sem conexão com o servidor. Verifique a internet.',
};

export function LoginScreen({ onBackToApp }: { onBackToApp?: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'ERROR';
      setError(LOGIN_MESSAGES[code] ?? 'Não foi possível entrar. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={shell}>
      <form onSubmit={submit} className="w-full max-w-[380px]">
        <Marca />
        <h1 className="titulo mt-8 text-[34px]">Entrar</h1>
        <p className="mt-1.5 text-[15px] text-grafite">Console de mapas e publicações.</p>

        <div className="mt-7 space-y-4">
          <label className="block">
            <span className="rotulo-campo">E-mail</span>
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required className="campo" />
          </label>
          <label className="block">
            <span className="rotulo-campo">Senha</span>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="campo" />
          </label>
        </div>

        {error && (
          <p role="alert" className="aviso mt-4">
            {error}
          </p>
        )}

        <button type="submit" disabled={busy} className="btn btn-asfalto btn-lg mt-6 w-full">
          <LogIn size={18} />
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
        {onBackToApp && (
          <button type="button" onClick={onBackToApp} className="btn btn-fantasma mt-2 w-full">
            Voltar ao mapa
          </button>
        )}
      </form>
    </div>
  );
}
