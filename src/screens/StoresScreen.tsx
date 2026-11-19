import React, { useMemo, useState } from 'react';
import { Bike, Search, User } from 'lucide-react';
import type { BuildingMap, CategoryType, StoreUnit, UserProfile } from '../types/map';
import { haptics } from '../utils/haptics';
import { routeDistancesFrom } from '../utils/pathfinding';
import { resolveUnitDoorNode } from '../utils/mapRules';
import { CATEGORY_LABEL, Monograma, walkMinutes } from '../ui/kit';

export interface StoreChoice {
  unit: StoreUnit;
  doorNodeId: string;
  meters: number;
}

interface StoresScreenProps {
  buildingMap: BuildingMap;
  originId: string;
  userProfile: UserProfile;
  onToggleProfile: (profile: UserProfile) => void;
  onSelect: (choice: StoreChoice) => void;
  onChangeOrigin: () => void;
}

export const StoresScreen: React.FC<StoresScreenProps> = ({ buildingMap, originId, userProfile, onToggleProfile, onSelect, onChangeOrigin }) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CategoryType | 'all'>('all');

  const origin = buildingMap.nodes.find((n) => n.id === originId);
  const elevation = (floorId: string | undefined) => buildingMap.floors.find((f) => f.id === floorId)?.elevation ?? 0;
  const floorName = (floorId: string) => buildingMap.floors.find((f) => f.id === floorId)?.name ?? '';

  // Distância real (metros a pé) da posição atual até a porta de cada loja, numa única busca no grafo.
  const { stores, unreachable } = useMemo(() => {
    const meters = routeDistancesFrom(buildingMap, originId, userProfile);
    const reachable: StoreChoice[] = [];
    let missing = 0;
    for (const unit of buildingMap.units) {
      const door = resolveUnitDoorNode(buildingMap, unit);
      const d = door ? meters.get(door.id) : undefined;
      if (!door || d === undefined) {
        missing++;
        continue;
      }
      if (door.id === originId) continue; // já estou nesta loja
      reachable.push({ unit, doorNodeId: door.id, meters: Math.round(d) });
    }
    reachable.sort((a, b) => a.meters - b.meters);
    return { stores: reachable, unreachable: missing };
  }, [buildingMap, originId, userProfile]);

  const categories = useMemo(() => {
    const present = new Set(stores.map((s) => s.unit.category));
    return (Object.keys(CATEGORY_LABEL) as CategoryType[]).filter((c) => present.has(c));
  }, [stores]);

  const q = search.trim().toLowerCase();
  const filtered = stores.filter(
    (s) =>
      (category === 'all' || s.unit.category === category) &&
      (!q || s.unit.name.toLowerCase().includes(q) || (s.unit.code ?? '').toLowerCase().includes(q) || (s.unit.sector ?? '').toLowerCase().includes(q)),
  );

  return (
    <div className="flex h-full flex-col bg-papel">
      <header className="shrink-0 space-y-3 border-b border-linha px-5 pb-3 pt-[calc(env(safe-area-inset-top)+14px)]">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="rotulo">Você está em</p>
            <p className="truncate text-[17px] font-semibold leading-tight">{origin?.label || 'Posição atual'}</p>
          </div>
          <button type="button" onClick={onChangeOrigin} className="btn btn-sm btn-contorno shrink-0">
            Trocar
          </button>
        </div>

        <div className="segmentado" role="group" aria-label="Perfil">
          <button
            type="button"
            aria-pressed={userProfile === 'courier'}
            onClick={() => {
              haptics.light();
              onToggleProfile('courier');
            }}
          >
            <Bike size={16} /> Entregador
          </button>
          <button
            type="button"
            aria-pressed={userProfile === 'customer'}
            onClick={() => {
              haptics.light();
              onToggleProfile('customer');
            }}
          >
            <User size={16} /> Visitante
          </button>
        </div>

        <label className="relative block">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-concreto" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={userProfile === 'courier' ? 'Buscar loja para retirada' : 'Buscar loja'}
            aria-label="Buscar loja"
            className="campo pl-10"
          />
        </label>

        {categories.length > 1 && (
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none]">
            {(['all', ...categories] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  haptics.light();
                  setCategory(c);
                }}
                aria-pressed={category === c}
                className={`h-8 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                  category === c ? 'bg-asfalto text-white' : 'bg-trilho text-grafite hover:bg-linha-forte'
                }`}
              >
                {c === 'all' ? 'Todas' : CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
        {unreachable > 0 && (
          <p className="nota mx-5 mt-3">
            {unreachable} {unreachable === 1 ? 'loja não tem' : 'lojas não têm'} rota a partir daqui
            {userProfile === 'customer' ? ' para visitantes' : ''}. Troque de entrada ou de perfil para vê-{unreachable === 1 ? 'la' : 'las'}.
          </p>
        )}

        {filtered.length === 0 ? (
          <div className="px-8 py-16 text-center">
            <p className="text-[16px] font-semibold">Nenhuma loja encontrada</p>
            <p className="mt-1 text-[14px] text-concreto">
              {q ? `Nada corresponde a “${search.trim()}”.` : 'Não há lojas com rota a partir desta posição.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-linha">
            {filtered.map((s) => {
              const note = userProfile === 'courier' ? s.unit.courierPickup?.windowName || s.unit.courierPickup?.notes : s.unit.description;
              return (
                <li key={s.unit.id}>
                  <button
                    type="button"
                    onClick={() => {
                      haptics.light();
                      onSelect(s);
                    }}
                    className="flex min-h-[72px] w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-piso active:bg-trilho"
                  >
                    <Monograma nome={s.unit.name} cor={s.unit.bgColor || s.unit.color} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold leading-tight">{s.unit.name}</span>
                      <span className="mt-0.5 block truncate text-[13px] text-concreto">
                        {[s.unit.code, floorName(s.unit.floorId), s.unit.sector].filter(Boolean).join(' · ')}
                      </span>
                      {s.unit.floorId !== origin?.floorId && (
                        <span className="etiqueta etiqueta-faixa mt-1">
                          {elevation(s.unit.floorId) > elevation(origin?.floorId) ? 'Subir' : 'Descer'} para{' '}
                          {buildingMap.floors.find((f) => f.id === s.unit.floorId)?.shortName}
                        </span>
                      )}
                      {note && <span className="mt-0.5 block truncate text-[13px] text-grafite">{note}</span>}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="num block text-[22px] font-bold leading-none">
                        {s.meters}
                        <span className="ml-0.5 text-[13px] font-semibold text-concreto">m</span>
                      </span>
                      <span className="mt-1 block text-[12px] text-concreto">{walkMinutes(s.meters)} min</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
