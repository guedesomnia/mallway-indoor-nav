import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { BuildingMap } from '../types/map';
import { parseQrPayload } from '../utils/qr';
import { audioNav } from '../utils/audioNavigation';
import { haptics } from '../utils/haptics';

// jsQR (~130 KB) só é baixado quando o aparelho não tem leitor de QR nativo (iPhone/Safari).
let jsQRLoader: Promise<typeof import('jsqr').default> | null = null;
const loadJsQR = () => (jsQRLoader ??= import('jsqr').then((m) => m.default));

type DetectorLike = { detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
const SCAN_TIMEOUT_MS = 90_000; // câmera ligada à toa gasta a bateria do entregador

interface QrScannerProps {
  buildingMap: BuildingMap;
  titulo?: string;
  onAccept: (entranceId: string, entranceName: string) => void;
  onOtherMall?: (url: string) => void;
  /** Fechou sem ler nada. `motivo` explica quando foi por falha (câmera negada, tempo esgotado). */
  onClose: (motivo?: string) => void;
}

/** Leitor de placa em tela cheia: câmera + digitação do código. Só aceita placas deste shopping. */
export function QrScanner({ buildingMap, titulo = 'Leitor de placa', onAccept, onOtherMall, onClose }: QrScannerProps) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const lockedRef = useRef(false);
  const lastRejectedRef = useRef<{ raw: string; at: number } | null>(null);

  // Abre a câmera traseira
  useEffect(() => {
    let alive = true;
    let s: MediaStream | null = null;
    if (!navigator.mediaDevices?.getUserMedia) {
      onClose('Este navegador não permite usar a câmera. Escolha a entrada na lista ou digite o código da placa.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then((got) => {
        if (!alive) {
          got.getTracks().forEach((t) => t.stop());
          return;
        }
        s = got;
        setStream(got);
        audioNav.playChime('ping');
      })
      .catch(() => alive && onClose('Não foi possível usar a câmera. Escolha a entrada na lista ou digite o código da placa.'));
    return () => {
      alive = false;
      s?.getTracks().forEach((t) => t.stop());
    };
    // abre uma vez
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
  }, [stream]);

  const acceptCode = useCallback(
    (raw: string): boolean => {
      const result = parseQrPayload(raw, buildingMap, window.location.origin);
      if (result.kind === 'invalid') {
        const last = lastRejectedRef.current;
        if (!last || last.raw !== raw || Date.now() - last.at > 4000) {
          lastRejectedRef.current = { raw, at: Date.now() };
          setMessage(result.reason);
          haptics.light();
        }
        return false;
      }
      if (lockedRef.current) return true;
      lockedRef.current = true;
      if (result.kind === 'other-mall') {
        onOtherMall?.(result.url);
        return true;
      }
      setMessage(null);
      setAccepted(result.entranceName);
      haptics.success();
      audioNav.playChime('arrival');
      window.setTimeout(() => onAccept(result.entranceId, result.entranceName), 650);
      return true;
    },
    [buildingMap, onAccept, onOtherMall],
  );

  // Leitura: BarcodeDetector nativo quando existe; jsQR (canvas) no iPhone e onde o nativo falha.
  useEffect(() => {
    if (!stream) return;
    let cancelled = false;
    let lastRun = 0;
    let raf = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let detector: DetectorLike | null = null;
    try {
      const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => DetectorLike }).BarcodeDetector;
      if (Native) detector = new Native({ formats: ['qr_code'] });
    } catch {
      detector = null;
    }
    const decode = async (video: HTMLVideoElement): Promise<string | null> => {
      if (detector) {
        try {
          const found = await detector.detect(video);
          return found.length ? found[0].rawValue : null;
        } catch {
          detector = null;
        }
      }
      if (!ctx || !video.videoWidth) return null;
      const jsQR = await loadJsQR();
      const w = 480;
      const h = Math.round((video.videoHeight * w) / video.videoWidth);
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(video, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      return jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
    };
    const tick = async (now: number) => {
      if (cancelled || lockedRef.current) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && now - lastRun > 250) {
        lastRun = now;
        const raw = await decode(video).catch(() => null);
        if (raw && !cancelled) acceptCode(raw);
      }
      if (!cancelled && !lockedRef.current) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [stream, acceptCode]);

  // Desliga sozinho se ninguém ler nada (bateria)
  useEffect(() => {
    const t = window.setTimeout(() => onClose('Câmera desligada para poupar bateria.'), SCAN_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [onClose]);

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualCode.trim() && acceptCode(manualCode)) setManualCode('');
  };

  return (
    <div className="sobre-escuro absolute inset-0 z-50 flex flex-col overflow-hidden bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-black/35" />

      <div className="relative flex items-center justify-between px-3 pt-[calc(env(safe-area-inset-top)+8px)]">
        <button type="button" onClick={() => onClose()} className="btn-icone bg-black/40" aria-label="Fechar câmera">
          <X size={22} />
        </button>
        <p className="rotulo text-white/80">{titulo}</p>
        <span className="w-11" />
      </div>

      <div className="relative flex flex-1 items-center justify-center px-8">
        <div className="relative aspect-square w-full max-w-[260px]">
          {(['left-0 top-0 border-l-4 border-t-4 rounded-tl-[14px]', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-[14px]', 'left-0 bottom-0 border-l-4 border-b-4 rounded-bl-[14px]', 'right-0 bottom-0 border-r-4 border-b-4 rounded-br-[14px]'] as const).map((c) => (
            <span key={c} className={`absolute h-10 w-10 border-faixa ${c}`} />
          ))}
          {accepted && (
            <div className="tela-entra absolute inset-2 flex flex-col items-center justify-center gap-2 rounded-[10px] bg-saida text-center">
              <Check size={40} strokeWidth={2.5} />
              <p className="px-3 text-[15px] font-semibold leading-tight">{accepted}</p>
            </div>
          )}
        </div>
      </div>

      <div className="relative space-y-3 bg-gradient-to-t from-black/85 to-transparent px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-10">
        <p className="text-center text-[15px] font-medium" aria-live="polite">
          {message ?? 'Enquadre o QR Code da placa'}
        </p>
        <form onSubmit={submitManual} className="flex gap-2">
          <input
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Código impresso na placa"
            aria-label="Código impresso na placa"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="campo border-white/20 bg-white/10 text-white placeholder:text-white/50 focus:border-faixa focus:bg-white/15"
          />
          <button type="submit" className="btn btn-sinal" disabled={!manualCode.trim()}>
            Ir
          </button>
        </form>
      </div>
    </div>
  );
}
