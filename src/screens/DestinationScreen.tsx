import React, { useMemo } from 'react';
import { ArrowDown, ArrowUp, Clock, Navigation, Phone } from 'lucide-react';
import type { BuildingMap, StoreUnit, UserProfile } from '../types/map';
import { haptics } from '../utils/haptics';
import { BarraTopo, CATEGORY_LABEL, Monograma, walkMinutes } from '../ui/kit';
import { calculateIndoorRoute } from '../utils/pathfinding';
import { primeSensors } from '../utils/sensorPermissions';
import { CONNECTOR_LABEL, routeLegs } from '../utils/maneuvers';

interface DestinationScreenProps {
  buildingMap: BuildingMap;
  unit: StoreUnit;
  meters: number;
  originId: string;
  targetNodeId: string;
  userProfile: UserProfile;
  onBack: () => void;
  onStartRoute: () => void;
}

/** Só mostra o que está cadastrado no mapa. Loja sem informação não ganha texto inventado. */
export const DestinationScreen: React.FC<DestinationScreenProps> = ({ buildingMap, unit, meters, originId, targetNodeId, userProfile, onBack, onStartRoute }) => {
  const floor = buildingMap.floors.find((f) => f.id === unit.floorId);
  const pickup = unit.courierPickup;
  const isCourier = userProfile === 'courier';
  const legs = useMemo(() => {
    const r = calculateIndoorRoute(buildingMap, originId, targetNodeId, userProfile);
    return r ? routeLegs(buildingMap, r) : [];
  }, [buildingMap, originId, targetNodeId, userProfile]);
  const changesFloor = legs.some((l) => l.kind === 'connector');

  return (
    <div className="flex h-full flex-col bg-papel">
      <BarraTopo titulo={buildingMap.name} onVoltar={onBack} />

      <div className="flex-1 overflow-y-auto">
        <div className="px-5 pt-6">
          <Monograma nome={unit.name} cor={unit.bgColor || unit.color} tamanho={56} />
          <h1 className="titulo mt-4 text-[32px]">{unit.name}</h1>
          <p className="mt-1.5 text-[15px] text-grafite">
            {[unit.code, floor?.name, unit.sector].filter(Boolean).join(' · ')}
          </p>
          <span className="etiqueta mt-3">{CATEGORY_LABEL[unit.category] ?? 'Loja'}</span>
        </div>

        <dl className="mx-5 mt-6 grid grid-cols-2 divide-x divide-linha rounded-[14px] bg-piso">
          <div className="px-4 py-4">
            <dt className="rotulo">Distância a pé</dt>
            <dd className="num mt-1 text-[40px] font-bold leading-none">
              {meters}
              <span className="ml-1 text-[18px] font-semibold text-concreto">m</span>
            </dd>
          </div>
          <div className="px-4 py-4">
            <dt className="rotulo">Tempo estimado</dt>
            <dd className="num mt-1 text-[40px] font-bold leading-none">
              {walkMinutes(meters)}
              <span className="ml-1 text-[18px] font-semibold text-concreto">min</span>
            </dd>
          </div>
        </dl>

        <div className="space-y-6 px-5 py-6">
          {changesFloor && (
            <section>
              <h2 className="rotulo mb-2">Como chegar</h2>
              <ol className="cartao divide-y divide-linha">
                {legs.map((l, i) =>
                  l.kind === 'walk' ? (
                    <li key={i} className="flex items-center gap-3 px-4 py-3">
                      <span className="num flex h-9 min-w-9 items-center justify-center rounded-[8px] bg-asfalto px-1.5 text-[14px] font-bold text-white">{l.floorShort}</span>
                      <span className="flex-1 text-[15px]">Caminhe pelo {l.floorName}</span>
                      <span className="num text-[17px] font-bold">{l.meters} m</span>
                    </li>
                  ) : (
                    <li key={i} className="flex items-center gap-3 bg-faixa-clara px-4 py-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-faixa text-asfalto">{l.up ? <ArrowUp size={18} strokeWidth={2.5} /> : <ArrowDown size={18} strokeWidth={2.5} />}</span>
                      <span className="flex-1 text-[15px]">
                        <span className="font-semibold">{l.name}</span>
                        <span className="block text-[13px] text-grafite">
                          {CONNECTOR_LABEL[l.type]} · {l.up ? 'suba' : 'desça'} para {l.toFloorName}
                        </span>
                      </span>
                    </li>
                  ),
                )}
              </ol>
            </section>
          )}

          {isCourier && (
            <section>
              <h2 className="rotulo mb-2">Retirada</h2>
              {pickup?.windowName || pickup?.notes ? (
                <div className="placa px-4 py-3.5">
                  {pickup.windowName && <p className="text-[16px] font-semibold leading-snug">{pickup.windowName}</p>}
                  {pickup.notes && <p className={`text-[14px] leading-snug text-white/75 ${pickup.windowName ? 'mt-1' : ''}`}>{pickup.notes}</p>}
                </div>
              ) : (
                <p className="text-[14px] text-concreto">Esta loja não cadastrou instruções de retirada. Dirija-se ao balcão.</p>
              )}
            </section>
          )}

          {(unit.description || unit.operatingHours || unit.phone || unit.customerNotes) && (
            <section>
              <h2 className="rotulo mb-2">Sobre a loja</h2>
              <div className="space-y-2.5 text-[15px] text-grafite">
                {unit.description && <p>{unit.description}</p>}
                {!isCourier && unit.customerNotes && <p>{unit.customerNotes}</p>}
                {unit.operatingHours && (
                  <p className="flex items-center gap-2">
                    <Clock size={16} className="shrink-0 text-concreto" /> {unit.operatingHours}
                  </p>
                )}
                {unit.phone && (
                  <a href={`tel:${unit.phone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-2 font-medium text-asfalto underline decoration-linha-forte underline-offset-4">
                    <Phone size={16} className="shrink-0 text-concreto" /> {unit.phone}
                  </a>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-linha bg-papel px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3">
        <button
          type="button"
          onClick={() => {
            haptics.medium();
            // no mesmo toque: permissões de movimento e bússola (o iPhone exige um toque); a rota já abre contando passos
            void primeSensors();
            onStartRoute();
          }}
          className="btn btn-sinal btn-lg w-full"
        >
          <Navigation size={20} strokeWidth={2.25} />
          Iniciar rota
        </button>
      </div>
    </div>
  );
};
