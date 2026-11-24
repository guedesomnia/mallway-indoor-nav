import React, { useMemo, useState } from 'react';
import { ArrowLeft, Bike, ChevronRight, DoorOpen, Search, X } from 'lucide-react';
import type { BuildingMap, CategoryType, StoreUnit, UserProfile, WayNode } from '../types/map';
import { haptics } from '../utils/haptics';
import { routeDistancesFrom } from '../utils/pathfinding';
import { listEntrances, resolveUnitDoorNode } from '../utils/mapRules';
import { CATEGORY_ICON, CATEGORY_LABEL, COURIER_ONLY_CATEGORIES, Monograma, walkMinutes } from '../ui/kit';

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
  onSelectExit: (exit: WayNode) => void;
  onChangeOrigin: () => void;
}

type Filtro = CategoryType | 'all' | 'exits';

/** Remove acentos para a busca: "cafe" acha "Café". */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Guia do shopping: "o que você procura?" por categoria, busca e a lista por distância a pé.
 * O visitante leu a placa e está parado na frente dela: tudo aqui precisa ser decidido em segundos.
 */
export const StoresScreen: React.FC<StoresScreenProps> = ({ buildingMap, originId, userProfile, onToggleProfile, onSelect, onSelectExit, onChangeOrigin }) => {
  const [search, setSearch] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('all');
  const [showAll, setShowAll] = useState(false);
  const isCourier = userProfile === 'courier';

  const origin = buildingMap.nodes.find((n) => n.id === originId);
  const floorOf = (floorId: string | undefined) => buildingMap.floors.find((f) => f.id === floorId);

  // Distância real (metros a pé) da posição atual até cada porta e saída, numa única busca no grafo.
  const { stores, exits, unreachable } = useMemo(() => {
    const meters = routeDistancesFrom(buildingMap, originId, userProfile);
    const reachable: StoreChoice[] = [];
    let missing = 0;
    for (const unit of buildingMap.units) {
      if (!isCourier && COURIER_ONLY_CATEGORIES.has(unit.category)) continue;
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
    const exitList = listEntrances(buildingMap)
      .filter((e) => e.type !== 'qr_anchor' && e.id !== originId && meters.has(e.id))
      .map((e) => ({ node: e, meters: Math.round(meters.get(e.id) as number) }))
      .sort((a, b) => a.meters - b.meters);
    return { stores: reachable, exits: exitList, unreachable: missing };
  }, [buildingMap, originId, userProfile, isCourier]);

  const counts = useMemo(() => {
    const m = new Map<CategoryType, number>();
    for (const s of stores) m.set(s.unit.category, (m.get(s.unit.category) ?? 0) + 1);
    return m;
  }, [stores]);
  const categories = (Object.keys(CATEGORY_LABEL) as CategoryType[]).filter((c) => counts.has(c));

  const q = fold(search.trim());
  const searching = q.length > 0;
  const filtered = stores.filter((s) => {
    if (searching) {
      const hay = fold([s.unit.name, s.unit.code, s.unit.sector, CATEGORY_LABEL[s.unit.category], s.unit.description].filter(Boolean).join(' '));
      return hay.includes(q);
    }
    return filtro === 'all' || s.unit.category === filtro;
  });

  const escolher = (f: Filtro) => {
    haptics.light();
    setFiltro(f);
  };

  const showGuide = !searching && filtro === 'all';
  const titulo = filtro === 'all' ? '' : filtro === 'exits' ? 'Saídas' : CATEGORY_LABEL[filtro];

  return (
    <div className="flex h-full flex-col bg-papel">
      <header className="shrink-0 space-y-3 border-b border-linha px-5 pb-3 pt-[calc(env(safe-area-inset-top)+14px)]">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="rotulo">Você está em</p>
            <p className="truncate text-[17px] font-semibold leading-tight">
              {origin?.label || 'Posição atual'}
              {buildingMap.floors.length > 1 && origin && <span className="font-medium text-concreto"> · {floorOf(origin.floorId)?.shortName}</span>}
            </p>
          </div>
          <button type="button" onClick={onChangeOrigin} className="btn btn-sm btn-contorno shrink-0">
            Trocar
          </button>
        </div>

        {isCourier && (
          <div className="flex items-center gap-2 rounded-[10px] bg-faixa/25 px-3 py-2 text-[13px] font-semibold">
            <Bike size={16} />
            <span className="flex-1">Modo entregador · rotas de serviço e balcões de retirada</span>
            <button type="button" onClick={() => onToggleProfile('customer')} className="underline underline-offset-2">
              Sair
            </button>
          </div>
        )}

        <label className="relative block">
          <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-concreto" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isCourier ? 'Buscar loja para retirada' : 'Buscar loja, serviço ou banheiro'}
            aria-label="Buscar"
            enterKeyHint="search"
            className="campo pl-10 pr-10"
          />
          {searching && (
            <button type="button" onClick={() => setSearch('')} aria-label="Limpar busca" className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-concreto">
              <X size={18} />
            </button>
          )}
        </label>

        {!searching && filtro !== 'all' && (
          <button type="button" onClick={() => escolher('all')} className="-ml-1 flex items-center gap-1.5 text-[15px] font-semibold">
            <ArrowLeft size={18} /> {titulo}
          </button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]">
        {showGuide && (
          <section className="px-5 pt-4" aria-label="Categorias">
            <h2 className="rotulo mb-2">O que você procura?</h2>
            <ul className="grid grid-cols-2 gap-2">
              {categories.map((c) => {
                const Icon = CATEGORY_ICON[c];
                return (
                  <li key={c}>
                    <button
                      type="button"
                      onClick={() => escolher(c)}
                      className="flex h-[60px] w-full items-center gap-2.5 rounded-[12px] bg-trilho px-3 text-left transition-colors hover:bg-linha-forte active:bg-linha-forte"
                    >
                      <Icon size={20} className="shrink-0 text-asfalto" />
                      <span className="min-w-0 flex-1 text-[14px] font-semibold leading-tight">{CATEGORY_LABEL[c]}</span>
                      <span className="num text-[13px] text-concreto">{counts.get(c)}</span>
                    </button>
                  </li>
                );
              })}
              {exits.length > 0 && (
                <li>
                  <button
                    type="button"
                    onClick={() => escolher('exits')}
                    className="flex h-[60px] w-full items-center gap-2.5 rounded-[12px] bg-trilho px-3 text-left transition-colors hover:bg-linha-forte active:bg-linha-forte"
                  >
                    <DoorOpen size={20} className="shrink-0 text-saida" />
                    <span className="min-w-0 flex-1 text-[14px] font-semibold leading-tight">Saídas</span>
                    <span className="num text-[13px] text-concreto">{exits.length}</span>
                  </button>
                </li>
              )}
            </ul>
            <h2 className="rotulo mb-1 mt-6">Mais perto de você</h2>
          </section>
        )}

        {unreachable > 0 && filtro !== 'exits' && (
          <p className="nota mx-5 mt-3">
            {unreachable} {unreachable === 1 ? 'lugar não tem' : 'lugares não têm'} rota a partir daqui
            {isCourier ? '' : ' para visitantes'}. Troque de ponto de partida para {unreachable === 1 ? 'vê-lo' : 'vê-los'}.
          </p>
        )}

        {filtro === 'exits' && !searching ? (
          <ul className="divide-y divide-linha">
            {exits.map(({ node, meters }) => (
              <li key={node.id}>
                <button
                  type="button"
                  onClick={() => {
                    haptics.light();
                    onSelectExit(node);
                  }}
                  className="flex min-h-[64px] w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-piso active:bg-trilho"
                >
                  <DoorOpen size={22} className="shrink-0 text-saida" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-semibold leading-tight">{node.label || 'Saída'}</span>
                    <span className="mt-0.5 block text-[13px] text-concreto">
                      {node.type === 'courier_parking' ? 'Ponto de entregadores' : 'Saída'} · {floorOf(node.floorId)?.name}
                    </span>
                  </span>
                  <Distancia meters={meters} />
                </button>
              </li>
            ))}
          </ul>
        ) : filtered.length === 0 ? (
          <div className="px-8 py-16 text-center">
            <p className="text-[16px] font-semibold">Nada encontrado</p>
            <p className="mt-1 text-[14px] text-concreto">{searching ? `Nenhum lugar corresponde a “${search.trim()}”.` : 'Não há lugares com rota a partir desta posição.'}</p>
          </div>
        ) : (
          <ul className="divide-y divide-linha">
            {(showGuide && !showAll ? filtered.slice(0, 8) : filtered).map((s) => {
              const note = isCourier ? s.unit.courierPickup?.windowName || s.unit.courierPickup?.notes : s.unit.description;
              const otherFloor = s.unit.floorId !== origin?.floorId;
              const up = (floorOf(s.unit.floorId)?.elevation ?? 0) > (floorOf(origin?.floorId)?.elevation ?? 0);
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
                        {[CATEGORY_LABEL[s.unit.category], s.unit.code, floorOf(s.unit.floorId)?.name].filter(Boolean).join(' · ')}
                      </span>
                      {otherFloor && (
                        <span className="etiqueta etiqueta-faixa mt-1">
                          {up ? 'Subir' : 'Descer'} para {floorOf(s.unit.floorId)?.shortName}
                        </span>
                      )}
                      {note && <span className="mt-0.5 block truncate text-[13px] text-grafite">{note}</span>}
                    </span>
                    <Distancia meters={s.meters} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {showGuide && !showAll && filtered.length > 8 && (
          <div className="px-5 pt-3">
            <button type="button" onClick={() => setShowAll(true)} className="btn btn-contorno w-full">
              Ver todos os {filtered.length} lugares
            </button>
          </div>
        )}

        {!isCourier && (
          <div className="px-5 py-6">
            <button
              type="button"
              onClick={() => {
                haptics.light();
                onToggleProfile('courier');
              }}
              className="flex w-full items-center gap-3 rounded-[12px] border border-linha px-4 py-3 text-left text-[14px] text-grafite"
            >
              <Bike size={18} className="shrink-0" />
              <span className="flex-1">Está fazendo uma entrega? Use o modo entregador.</span>
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

function Distancia({ meters }: { meters: number }) {
  return (
    <span className="shrink-0 text-right">
      <span className="num block text-[22px] font-bold leading-none">
        {meters}
        <span className="ml-0.5 text-[13px] font-semibold text-concreto">m</span>
      </span>
      <span className="mt-1 block text-[12px] text-concreto">{walkMinutes(meters)} min</span>
    </span>
  );
}
