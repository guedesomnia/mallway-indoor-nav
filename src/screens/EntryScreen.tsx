import React, { useState } from 'react';
import { ChevronRight, ScanLine } from 'lucide-react';
import type { BuildingMap } from '../types/map';
import { listEntrances } from '../utils/mapRules';
import { parseQrPayload } from '../utils/qr';
import { audioNav } from '../utils/audioNavigation';
import { haptics } from '../utils/haptics';
import { Marca } from '../ui/kit';
import { QrScanner } from '../components/QrScanner';

interface EntryScreenProps {
  buildingMap: BuildingMap;
  onScanned: (entranceId: string) => void;
  onOtherMall?: (url: string) => void;
  notice?: string | null;
}

export const EntryScreen: React.FC<EntryScreenProps> = ({ buildingMap, onScanned, onOtherMall, notice }) => {
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(notice ?? null);
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const entrances = listEntrances(buildingMap);
  const floorName = (floorId: string) => buildingMap.floors.find((f) => f.id === floorId)?.shortName ?? '';

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    const result = parseQrPayload(manualCode, buildingMap, window.location.origin);
    if (result.kind === 'entrance') {
      haptics.success();
      onScanned(result.entranceId);
    } else if (result.kind === 'other-mall') {
      onOtherMall?.(result.url);
    } else {
      setManualError(result.reason);
    }
  };

  return (
    <div className="relative flex h-full flex-col bg-piso">
      {scanning && (
        <QrScanner
          buildingMap={buildingMap}
          onOtherMall={onOtherMall}
          onAccept={(id, name) => {
            audioNav.speak(`Placa reconhecida. Você está em ${name}.`);
            setScanning(false);
            onScanned(id);
          }}
          onClose={(motivo) => {
            setScanning(false);
            if (motivo) setCameraError(motivo);
          }}
        />
      )}

      <div className="sobre-escuro shrink-0 bg-asfalto px-5 pb-6 pt-[calc(env(safe-area-inset-top)+16px)] text-white">
        <div className="flex items-center justify-between">
          <Marca tom="escuro" />
          <span className="rotulo max-w-[55%] truncate text-white/60">{buildingMap.name}</span>
        </div>
        <h1 className="titulo mt-7 text-[36px]">Onde você está?</h1>
        <p className="mt-2 text-[15px] text-white/70">Leia o QR Code da placa mais próxima. O mapa abre a partir dali.</p>
        <button
          type="button"
          onClick={() => {
            haptics.light();
            setCameraError(null);
            setScanning(true);
          }}
          className="btn btn-sinal btn-lg mt-6 w-full"
        >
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
                      {e.type === 'courier_parking' ? 'Ponto de entregadores' : e.type === 'qr_anchor' ? 'Placa' : 'Entrada'}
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
        <form onSubmit={submitManual} className="flex gap-2">
          <input
            value={manualCode}
            onChange={(e) => {
              setManualCode(e.target.value);
              setManualError(null);
            }}
            placeholder="Código impresso na placa"
            aria-label="Código impresso na placa"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="campo"
          />
          <button type="submit" className="btn btn-asfalto" disabled={!manualCode.trim()}>
            Ir
          </button>
        </form>
        {manualError && (
          <p role="alert" className="aviso mt-2">
            {manualError}
          </p>
        )}
      </div>
    </div>
  );
};
