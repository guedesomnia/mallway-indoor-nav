import React, { useMemo } from 'react';
import { Check, ChevronRight, DoorOpen, ShoppingBag } from 'lucide-react';
import type { BuildingMap, StoreUnit, UserProfile, WayNode } from '../types/map';
import { listEntrances } from '../utils/mapRules';
import { routeDistancesFrom } from '../utils/pathfinding';
import { haptics } from '../utils/haptics';
import { primeSensors } from '../utils/sensorPermissions';
import { walkMinutes } from '../ui/kit';

interface ArrivedScreenProps {
  buildingMap: BuildingMap;
  /** Nó onde a pessoa está agora (porta da loja ou saída). */
  hereNodeId: string;
  destName: string;
  unit: StoreUnit | null;
  userProfile: UserProfile;
  onAnotherStore: () => void;
  onGoToExit: (exit: WayNode) => void;
  onFinish: () => void;
}

export const ArrivedScreen: React.FC<ArrivedScreenProps> = ({ buildingMap, hereNodeId, destName, unit, userProfile, onAnotherStore, onGoToExit, onFinish }) => {
  const isCourier = userProfile === 'courier';
  const floor = unit ? buildingMap.floors.find((f) => f.id === unit.floorId) : undefined;
  const pickup = unit?.courierPickup;

  // Saídas reais deste shopping, com a distância a pé a partir de onde a pessoa está agora.
  const exits = useMemo(() => {
    const meters = routeDistancesFrom(buildingMap, hereNodeId, userProfile);
    return listEntrances(buildingMap)
      .filter((e) => e.id !== hereNodeId && meters.has(e.id))
      .map((e) => ({ node: e, meters: Math.round(meters.get(e.id) as number) }))
      .sort((a, b) => a.meters - b.meters);
  }, [buildingMap, hereNodeId, userProfile]);

  return (
    <div className="flex h-full flex-col bg-piso">
      {/* Verde de placa de saída: o único momento em que ele aparece */}
      <div className="sobre-escuro shrink-0 bg-saida px-5 pb-6 pt-[calc(env(safe-area-inset-top)+24px)] text-white">
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] bg-white text-saida">
          <Check size={26} strokeWidth={3} />
        </span>
        <h1 className="titulo mt-4 text-[36px]">Você chegou</h1>
        <p className="mt-1 text-[17px] font-medium text-white/90">{destName}</p>
        {unit && <p className="text-[14px] text-white/70">{[unit.code, floor?.name, unit.sector].filter(Boolean).join(' · ')}</p>}
      </div>

      <div className="flex-1 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-5">
        {unit && isCourier && (pickup?.windowName || pickup?.notes) && (
          <section className="mb-6">
            <h2 className="rotulo mb-2">Retirada</h2>
            <div className="placa px-4 py-3.5">
              {pickup.windowName && <p className="text-[16px] font-semibold leading-snug">{pickup.windowName}</p>}
              {pickup.notes && <p className={`text-[14px] leading-snug text-white/75 ${pickup.windowName ? 'mt-1' : ''}`}>{pickup.notes}</p>}
            </div>
          </section>
        )}

        <h2 className="rotulo mb-2">Para onde agora?</h2>
        <ul className="cartao divide-y divide-linha overflow-hidden">
          <li>
            <button
              type="button"
              onClick={() => {
                haptics.light();
                onAnotherStore();
              }}
              className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-piso active:bg-trilho"
            >
              <ShoppingBag size={20} className="shrink-0 text-grafite" />
              <span className="flex-1 text-[15px] font-semibold">{isCourier ? 'Outra retirada neste shopping' : 'Ir a outra loja'}</span>
              <ChevronRight size={18} className="shrink-0 text-concreto" />
            </button>
          </li>
          {exits.map(({ node, meters }) => (
            <li key={node.id}>
              <button
                type="button"
                onClick={() => {
                  haptics.light();
                  void primeSensors();
                  onGoToExit(node);
                }}
                className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-piso active:bg-trilho"
              >
                <DoorOpen size={20} className="shrink-0 text-grafite" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{node.label || 'Saída'}</span>
                  <span className="block text-[13px] text-concreto">
                    {node.type === 'courier_parking' ? 'Ponto de entregadores' : 'Saída'} · {walkMinutes(meters)} min
                  </span>
                </span>
                <span className="num shrink-0 text-[20px] font-bold">
                  {meters}
                  <span className="ml-0.5 text-[13px] font-semibold text-concreto">m</span>
                </span>
              </button>
            </li>
          ))}
        </ul>

        <button type="button" onClick={onFinish} className="btn btn-fantasma mt-4 w-full">
          Encerrar
        </button>
      </div>
    </div>
  );
};
