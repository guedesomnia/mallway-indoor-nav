import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Compass, X } from 'lucide-react';
import { Pictograma, type PictogramaTipo } from '../ui/kit';
import { relativeTurn } from '../utils/maneuvers';
import type { CompassStatus } from '../utils/useCompass';

interface ImmersiveViewProps {
  /** Direção real (bússola) em que a pessoa deve andar agora; null se a planta não tem o norte medido. */
  bearing: number | null;
  heading: number | null;
  compassStatus: CompassStatus;
  sign: { tipo: PictogramaTipo; titulo: string; detalhe: string };
  remainingMeters: number;
  arrived: boolean;
  miniMap: ReactNode;
  onClose: () => void;
}

const TURN_FROM_SIGN: Partial<Record<PictogramaTipo, number>> = { left: -90, right: 90, back: 180 };

/**
 * Câmera traseira com uma seta "pintada no chão". Com bússola + norte da planta, a seta gira conforme o
 * celular vira e aponta para a direção real do caminho. Sem isso, mostra só a próxima manobra (não finge precisão).
 */
export function ImmersiveView({ bearing, heading, compassStatus, sign, remainingMeters, arrived, miniMap, onClose }: ImmersiveViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let alive = true;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((s) => {
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch(() => alive && setCameraError('Câmera indisponível: a seta continua valendo.'));
    if (!navigator.mediaDevices) setCameraError('Câmera indisponível: a seta continua valendo.');
    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const live = bearing !== null && heading !== null && compassStatus === 'ok';
  const turn = live ? relativeTurn(bearing, heading) : TURN_FROM_SIGN[sign.tipo] ?? 0;
  const aligned = live && Math.abs(turn) <= 20;
  const behind = live && Math.abs(turn) >= 120;

  let hint: string;
  if (arrived) hint = 'Você chegou';
  else if (!live) hint = bearing !== null && compassStatus === 'idle' ? 'Gire o celular devagar para calibrar a bússola' : 'Siga a seta da próxima manobra';
  else if (behind) hint = 'O caminho está atrás de você';
  else if (aligned) hint = 'Siga em frente';
  else hint = turn > 0 ? 'Vire um pouco à direita' : 'Vire um pouco à esquerda';

  return (
    <div className="absolute inset-0 z-40 overflow-hidden bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/70" />

      {/* Placa de manobra */}
      <div className="placa absolute inset-x-3 top-[calc(env(safe-area-inset-top)+12px)] flex items-center gap-3 p-3" role="status" aria-live="polite">
        <Pictograma tipo={sign.tipo} />
        <div className="min-w-0 flex-1">
          <p className="titulo truncate text-[21px]">{sign.titulo}</p>
          <p className="truncate text-[14px] text-white/70">{sign.detalhe}</p>
        </div>
        <button type="button" onClick={onClose} className="btn-icone" aria-label="Voltar ao mapa">
          <X size={22} />
        </button>
      </div>

      {/* Seta no chão */}
      <div className="absolute inset-x-0 bottom-[30%] flex justify-center" style={{ perspective: '520px' }}>
        <div style={{ transform: 'rotateX(58deg)', transformStyle: 'preserve-3d' }}>
          <div className="transition-transform duration-200 ease-out" style={{ transform: `rotate(${arrived ? 0 : turn}deg)` }}>
            <svg width="190" height="230" viewBox="-95 -125 190 230" aria-hidden>
              {arrived ? (
                <>
                  <circle r="70" fill="#0e7a45" stroke="#ffffff" strokeWidth="8" />
                  <path d="M -30 0 L -8 22 L 34 -22" fill="none" stroke="#ffffff" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
                </>
              ) : (
                <path
                  d="M 0 -118 L 78 -20 L 30 -20 L 30 100 L -30 100 L -30 -20 L -78 -20 Z"
                  fill={aligned ? '#ffc21a' : 'rgba(255,194,26,0.85)'}
                  stroke="#16181c"
                  strokeWidth="8"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          </div>
        </div>
      </div>

      {/* Rodapé: instrução, distância, minimapa */}
      <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
        <div className="min-w-0 flex-1">
          <p className="titulo text-[26px] leading-tight" aria-live="polite">
            {hint}
          </p>
          <p className="num mt-1 text-[15px] text-white/80">
            {arrived ? 'Confirme no mapa' : `Faltam ${remainingMeters} m`}
          </p>
          {[
            cameraError,
            compassStatus === 'denied'
              ? 'Bússola não autorizada: a seta mostra só a próxima manobra.'
              : compassStatus === 'unsupported'
                ? 'Este aparelho não informa a bússola: a seta mostra só a próxima manobra.'
                : bearing === null
                  ? 'O norte desta planta ainda não foi medido: a seta mostra só a próxima manobra.'
                  : null,
          ]
            .filter(Boolean)
            .map((msg) => (
              <p key={msg} className="mt-2 flex items-start gap-1.5 text-[12px] leading-snug text-white/65">
                <Compass size={14} className="mt-px shrink-0" />
                {msg}
              </p>
            ))}
        </div>
        <div className="h-[132px] w-[112px] shrink-0 overflow-hidden rounded-[12px] shadow-[0_0_0_2px_#ffffff]">{miniMap}</div>
      </div>
    </div>
  );
}
