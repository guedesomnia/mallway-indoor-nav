import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, ScanLine, X } from 'lucide-react';
import type { BuildingMap } from '../types/map';
import { listEntrances } from '../utils/mapRules';
import { parseQrPayload } from '../utils/qr';
import { audioNav } from '../utils/audioNavigation';
import { haptics } from '../utils/haptics';
import { Marca } from '../ui/kit';

interface EntryScreenProps {
  buildingMap: BuildingMap;
  onScanned: (entranceId: string) => void;
  onOtherMall?: (url: string) => void;
  notice?: string | null;
}

// jsQR (~130 KB) só é baixado quando o aparelho não tem leitor de QR nativo (iPhone/Safari).
let jsQRLoader: Promise<typeof import('jsqr').default> | null = null;
const loadJsQR = () => (jsQRLoader ??= import('jsqr').then((m) => m.default));

type DetectorLike = { detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
const SCAN_TIMEOUT_MS = 90_000; // câmera ligada à toa gasta a bateria do entregador

export const EntryScreen: React.FC<EntryScreenProps> = ({ buildingMap, onScanned, onOtherMall, notice }) => {
  const [scanning, setScanning] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(notice ?? null);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const lockedRef = useRef(false); // depois de um código aceito, ignora leituras repetidas do mesmo quadro
  const lastRejectedRef = useRef<{ raw: string; at: number } | null>(null);

  const entrances = listEntrances(buildingMap);
  const floorName = (floorId: string) => buildingMap.floors.find((f) => f.id === floorId)?.shortName ?? '';

  const stopScanner = useCallback(() => {
    setCameraStream((prev) => {
      prev?.getTracks().forEach((track) => track.stop());
      return null;
    });
    lockedRef.current = false;
    setScanning(false);
    setAccepted(null);
    setScanMessage(null);
  }, []);

  const startScanner = async () => {
    haptics.light();
    setCameraError(null);
    setScanMessage(null);
    lockedRef.current = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Este navegador não permite usar a câmera. Escolha sua entrada na lista.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      setCameraStream(stream);
      setScanning(true);
      audioNav.playChime('ping');
    } catch (err: unknown) {
      console.warn('Erro ao solicitar acesso à câmera:', err);
      // Sem câmera não há beco sem saída: a lista de entradas continua logo abaixo.
      setCameraError('Não foi possível usar a câmera. Escolha sua entrada na lista ou digite o código da placa.');
    }
  };

  const acceptCode = useCallback(
    (raw: string): boolean => {
      const result = parseQrPayload(raw, buildingMap, window.location.origin);
      if (result.kind === 'invalid') {
        const last = lastRejectedRef.current;
        if (!last || last.raw !== raw || Date.now() - last.at > 4000) {
          lastRejectedRef.current = { raw, at: Date.now() };
          setScanMessage(result.reason);
          haptics.light();
        }
        return false;
      }
      if (lockedRef.current) return true;
      lockedRef.current = true;

      if (result.kind === 'other-mall') {
        stopScanner();
        onOtherMall?.(result.url);
        return true;
      }

      setScanMessage(null);
      setAccepted(result.entranceName);
      haptics.success();
      audioNav.playChime('arrival');
      audioNav.speak(`Placa reconhecida. Você está em ${result.entranceName}.`);
      window.setTimeout(() => {
        stopScanner();
        onScanned(result.entranceId);
      }, 700);
      return true;
    },
    [buildingMap, onOtherMall, onScanned, stopScanner],
  );

  useEffect(() => {
    if (scanning && videoRef.current && cameraStream) videoRef.current.srcObject = cameraStream;
  }, [scanning, cameraStream]);

  // Leitura de QR: BarcodeDetector nativo quando existe; jsQR (canvas) no iPhone/Safari e onde o nativo falha.
  useEffect(() => {
    if (!scanning || !cameraStream) return;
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
          detector = null; // detector quebrado neste aparelho: segue só com jsQR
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
  }, [scanning, cameraStream, acceptCode]);

  // Desliga a câmera sozinha se ninguém ler nada (bateria).
  useEffect(() => {
    if (!scanning) return;
    const t = window.setTimeout(() => {
      stopScanner();
      setCameraError('Câmera desligada para poupar bateria. Toque para ler de novo ou escolha a entrada na lista.');
    }, SCAN_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [scanning, stopScanner]);

  useEffect(() => {
    return () => {
      cameraStream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraStream]);

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    if (acceptCode(manualCode)) setManualCode('');
  };

  const manualForm = (dark: boolean) => (
    <form onSubmit={submitManual} className="flex gap-2">
      <input
        value={manualCode}
        onChange={(e) => setManualCode(e.target.value)}
        placeholder="Código impresso na placa"
        aria-label="Código impresso na placa"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        className={dark ? 'campo border-white/20 bg-white/10 text-white placeholder:text-white/50 focus:border-faixa focus:bg-white/15' : 'campo'}
      />
      <button type="submit" className={dark ? 'btn btn-sinal' : 'btn btn-asfalto'} disabled={!manualCode.trim()}>
        Ir
      </button>
    </form>
  );

  if (scanning) {
    return (
      <div className="sobre-escuro relative flex h-full flex-col overflow-hidden bg-black text-white">
        <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-black/35" />

        <div className="relative flex items-center justify-between px-3 pt-[calc(env(safe-area-inset-top)+8px)]">
          <button type="button" onClick={stopScanner} className="btn-icone bg-black/40" aria-label="Fechar câmera">
            <X size={22} />
          </button>
          <p className="rotulo text-white/80">Leitor de placa</p>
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
            {scanMessage ?? 'Enquadre o QR Code da placa'}
          </p>
          {manualForm(true)}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-piso">
      <div className="sobre-escuro shrink-0 bg-asfalto px-5 pb-6 pt-[calc(env(safe-area-inset-top)+16px)] text-white">
        <div className="flex items-center justify-between">
          <Marca tom="escuro" />
          <span className="rotulo max-w-[55%] truncate text-white/60">{buildingMap.name}</span>
        </div>
        <h1 className="titulo mt-7 text-[36px]">Onde você está?</h1>
        <p className="mt-2 text-[15px] text-white/70">Leia o QR Code da placa mais próxima. O mapa abre a partir dali.</p>
        <button type="button" onClick={startScanner} className="btn btn-sinal btn-lg mt-6 w-full">
          <ScanLine size={22} strokeWidth={2.25} />
          Ler QR da placa
        </button>
        {cameraError && (
          <p role="alert" className="mt-3 rounded-[10px] bg-white/10 px-3 py-2.5 text-[13px] leading-snug text-white/90">
            {cameraError}
          </p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-5">
        <p className="rotulo mb-2">Ou escolha sua entrada</p>
        {entrances.length === 0 ? (
          <p className="aviso">Este shopping ainda não tem entradas cadastradas.</p>
        ) : (
          <ul className="cartao divide-y divide-linha overflow-hidden">
            {entrances.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => {
                    haptics.light();
                    onScanned(e.id);
                  }}
                  className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-piso active:bg-trilho"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{e.label || 'Entrada'}</span>
                    <span className="block text-[13px] text-concreto">
                      {e.type === 'courier_parking' ? 'Ponto de entregadores' : 'Entrada'}
                      {floorName(e.floorId) ? ` · ${floorName(e.floorId)}` : ''}
                    </span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-concreto" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="rotulo mb-2 mt-6">Tem o código da placa?</p>
        {manualForm(false)}
        {scanMessage && (
          <p role="alert" className="aviso mt-2">
            {scanMessage}
          </p>
        )}
      </div>
    </div>
  );
};
