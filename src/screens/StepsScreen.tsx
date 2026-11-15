import React, { useMemo, useState } from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import type { BuildingMap, UserProfile } from '../types/map';
import { calculateIndoorRoute } from '../utils/pathfinding';
import { BarraTopo, Pictograma } from '../ui/kit';

interface StepsScreenProps {
  buildingMap: BuildingMap;
  originId: string;
  targetNodeId: string;
  destName: string;
  userProfile: UserProfile;
  onBack: () => void;
  onArrived: () => void;
}

export const StepsScreen: React.FC<StepsScreenProps> = ({ buildingMap, originId, targetNodeId, destName, userProfile, onBack, onArrived }) => {
  const [current, setCurrent] = useState(0);
  const route = useMemo(
    () => calculateIndoorRoute(buildingMap, originId, targetNodeId, userProfile),
    [buildingMap, originId, targetNodeId, userProfile],
  );

  const steps = useMemo(
    () =>
      (route?.instructions ?? []).map((i) =>
        i.iconType === 'destination' ? { ...i, title: 'Chegada', description: destName } : i,
      ),
    [route, destName],
  );

  if (!route || steps.length === 0) {
    return (
      <div className="flex h-full flex-col bg-papel">
        <BarraTopo titulo="Passo a passo" onVoltar={onBack} />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="titulo text-[26px]">Sem rota até aqui</p>
          <p className="text-[15px] text-grafite">Não há caminho da sua posição até {destName}.</p>
          <button type="button" onClick={onBack} className="btn btn-asfalto mt-2">
            Voltar
          </button>
        </div>
      </div>
    );
  }

  const isLast = current === steps.length - 1;
  const multiFloor = route.floorSegments.length > 1;

  return (
    <div className="flex h-full flex-col bg-piso">
      <BarraTopo
        titulo="Passo a passo"
        subtitulo={`${destName} · ${route.totalDistanceMeters} m · ${route.estimatedMinutes} min`}
        onVoltar={onBack}
        direita={
          <span className="num pr-3 text-[15px] font-bold text-concreto">
            {current + 1}/{steps.length}
          </span>
        }
      />

      <ol className="flex-1 overflow-y-auto px-5 py-5">
        {steps.map((s, idx) => {
          const done = idx < current;
          const active = idx === current;
          return (
            <li key={s.id} className="relative flex gap-3 pb-3 last:pb-0">
              {/* trilho vertical ligando os passos */}
              {idx < steps.length - 1 && <span className={`absolute left-[19px] top-10 bottom-0 w-0.5 ${done ? 'bg-asfalto' : 'bg-linha-forte'}`} />}
              <button
                type="button"
                onClick={() => setCurrent(idx)}
                aria-current={active ? 'step' : undefined}
                className="relative z-10 flex w-full items-start gap-3 text-left"
              >
                {active ? (
                  <Pictograma tipo={s.iconType} tamanho={40} />
                ) : (
                  <span
                    className={`num flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] text-[15px] font-bold ${
                      done ? 'bg-asfalto text-white' : 'bg-papel text-concreto shadow-[inset_0_0_0_1px_var(--color-linha-forte)]'
                    }`}
                  >
                    {done ? <Check size={18} strokeWidth={2.5} /> : idx + 1}
                  </span>
                )}
                <span className={`min-w-0 flex-1 rounded-[12px] px-3.5 py-2.5 ${active ? 'placa' : ''}`}>
                  <span className={`block leading-snug ${active ? 'titulo text-[20px]' : `text-[15px] font-semibold ${done ? 'text-concreto' : ''}`}`}>
                    {s.title}
                  </span>
                  <span className={`mt-0.5 block text-[14px] leading-snug ${active ? 'text-white/75' : 'text-concreto'}`}>
                    {s.description}
                    {multiFloor && s.floorName ? ` · ${s.floorName}` : ''}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid shrink-0 grid-cols-[auto_1fr] gap-2 border-t border-linha bg-papel px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3">
        <button type="button" className="btn btn-contorno btn-lg" onClick={() => setCurrent((c) => Math.max(0, c - 1))} disabled={current === 0} aria-label="Passo anterior">
          <ChevronLeft size={20} />
        </button>
        {isLast ? (
          <button type="button" className="btn btn-sinal btn-lg" onClick={onArrived}>
            <Check size={20} strokeWidth={2.5} /> Cheguei
          </button>
        ) : (
          <button type="button" className="btn btn-asfalto btn-lg" onClick={() => setCurrent((c) => c + 1)}>
            Próximo passo <ChevronRight size={20} />
          </button>
        )}
      </div>
    </div>
  );
};
