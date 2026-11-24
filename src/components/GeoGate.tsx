import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { LocateFixed, MapPinOff } from 'lucide-react';
import type { MallLocation } from '../types/map';
import { classifyPresence, formatDistance } from '../utils/geo';
import { Carregando, Marca } from '../ui/kit';

type Estado =
  | { kind: 'checking' }
  | { kind: 'ok' }
  | { kind: 'outside'; distanceM: number }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

const CACHE_KEY = 'mallway:presenca';
const CACHE_MS = 10 * 60_000;

function readCache(mallId: string): boolean {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return false;
    const v = JSON.parse(raw) as { mallId: string; at: number };
    return v.mallId === mallId && Date.now() - v.at < CACHE_MS;
  } catch {
    return false;
  }
}

function writeCache(mallId: string): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ mallId, at: Date.now() }));
  } catch {
    /* modo privado */
  }
}

function getPosition(highAccuracy: boolean, timeout: number): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: highAccuracy, timeout, maximumAge: 60_000 }),
  );
}

interface GeoGateProps {
  mallId: string;
  mallName: string;
  location: MallLocation | undefined;
  /** Equipe em pré-visualização ou teste: não exige estar no shopping. */
  bypass: boolean;
  children: ReactNode;
}

/**
 * Libera o mapa só para quem está no shopping. Regras:
 * - sem localização cadastrada, ou equipe: libera;
 * - localização negada ou desligada: pede para ativar;
 * - GPS mostra, com certeza, que está fora do raio: recusa e diz a distância;
 * - GPS sem resposta (comum dentro de prédio): libera — barrar quem está lá é pior que deixar passar.
 */
export function GeoGate({ mallId, mallName, location, bypass, children }: GeoGateProps) {
  const skip = bypass || !location || readCache(mallId);
  const [estado, setEstado] = useState<Estado>(skip ? { kind: 'ok' } : { kind: 'checking' });

  const verificar = useCallback(async () => {
    if (!location) return;
    setEstado({ kind: 'checking' });
    if (!('geolocation' in navigator) || !window.isSecureContext) {
      // Em desenvolvimento pela rede local (http) o navegador não dá localização: não bloqueia o teste.
      if (import.meta.env.DEV) setEstado({ kind: 'ok' });
      else setEstado({ kind: 'unavailable' });
      return;
    }
    let pos: GeolocationPosition | null = null;
    try {
      pos = await getPosition(false, 12_000);
    } catch (e) {
      const err = e as GeolocationPositionError;
      if (err.code === err.PERMISSION_DENIED) {
        setEstado({ kind: 'denied' });
        return;
      }
      try {
        pos = await getPosition(true, 15_000);
      } catch (e2) {
        const err2 = e2 as GeolocationPositionError;
        if (err2.code === err2.PERMISSION_DENIED) {
          setEstado({ kind: 'denied' });
          return;
        }
        if (err2.code === err2.POSITION_UNAVAILABLE) {
          setEstado({ kind: 'unavailable' });
          return;
        }
        // Tempo esgotado: típico de GPS dentro do prédio. Libera.
        writeCache(mallId);
        setEstado({ kind: 'ok' });
        return;
      }
    }
    const presence = classifyPresence(location, { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy });
    if (presence.kind === 'outside') {
      setEstado({ kind: 'outside', distanceM: presence.distanceM });
      return;
    }
    writeCache(mallId);
    setEstado({ kind: 'ok' });
  }, [location, mallId]);

  useEffect(() => {
    if (!skip) void verificar();
    // verifica uma vez ao abrir; novas tentativas são manuais
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (estado.kind === 'ok') return <>{children}</>;

  const shell = (icone: ReactNode, titulo: string, texto: ReactNode, acao?: ReactNode) => (
    <div className="sobre-escuro flex min-h-dvh flex-col bg-asfalto px-6 pb-8 pt-[calc(env(safe-area-inset-top)+20px)] text-white">
      <Marca tom="escuro" />
      <div className="flex flex-1 flex-col justify-center">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-[12px] bg-faixa text-asfalto">{icone}</span>
        <h1 className="titulo mt-6 max-w-[16ch] text-[36px]">{titulo}</h1>
        <div className="mt-3 max-w-[34ch] text-[16px] text-white/75">{texto}</div>
        {acao && <div className="mt-8">{acao}</div>}
      </div>
    </div>
  );

  if (estado.kind === 'checking') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-piso p-6">
        <Carregando texto={`Confirmando que você está no ${mallName}…`} />
      </div>
    );
  }

  if (estado.kind === 'outside') {
    return shell(
      <MapPinOff size={28} />,
      `Você não está no ${mallName}`,
      <p>
        Pela sua localização, você está a cerca de <span className="num font-semibold text-white">{formatDistance(estado.distanceM)}</span> do
        shopping. O mapa só abre para quem está lá.
      </p>,
      <button type="button" onClick={() => void verificar()} className="btn btn-sinal btn-lg">
        Já cheguei, verificar de novo
      </button>,
    );
  }

  return shell(
    <LocateFixed size={28} />,
    estado.kind === 'denied' ? 'Permita a localização' : 'Ative a localização',
    <>
      <p>O Por Aqui usa sua localização só para confirmar que você está no {mallName}. Ela não é guardada nem enviada a ninguém.</p>
      <p className="mt-3 text-[14px] text-white/55">
        {estado.kind === 'denied'
          ? 'No iPhone: Ajustes › Safari › Localização › Permitir. No Android: toque no cadeado ao lado do endereço › Permissões › Localização.'
          : 'Ligue a localização do aparelho e tente de novo.'}
      </p>
    </>,
    <button type="button" onClick={() => void verificar()} className="btn btn-sinal btn-lg">
      Tentar de novo
    </button>,
  );
}
