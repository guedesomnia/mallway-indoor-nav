import React, { useMemo, useRef, useState } from 'react';
import { BarChart3, Building2, Map as MapIcon, Pencil, Plus, Printer, QrCode, Search, Store, Trash2, X } from 'lucide-react';
import type { BuildingMap, CategoryType, Point, StoreUnit, WayEdge, WayNode } from '../types/map';
import { metersPerPixel, resolveUnitDoorNode } from '../utils/mapRules';
import { applyTracedCorridors, connectUnitDoor, dominantColorNear, loadPlanPixels, outlineAt, traceCorridors, type Pixels } from '../utils/planTrace';
import { CATEGORY_LABEL, Monograma } from '../ui/kit';
import { InteractiveMapCanvas } from './InteractiveMapCanvas';
import { MapStudioEditor, type EditorTool } from './MapStudioEditor';
import { PlatesList } from './MasterTeamDashboard';
import { FloorNorthEditor, LocationEditor } from './MallSettings';

type Secao = 'mapa' | 'lojas' | 'placas' | 'dados' | 'indicadores';

const SECOES: { id: Secao; label: string; icon: typeof MapIcon }[] = [
  { id: 'mapa', label: 'Mapa', icon: MapIcon },
  { id: 'lojas', label: 'Lojas', icon: Store },
  { id: 'placas', label: 'Placas', icon: QrCode },
  { id: 'dados', label: 'Dados do shopping', icon: Building2 },
  { id: 'indicadores', label: 'Indicadores', icon: BarChart3 },
];

interface AdminPanelProps {
  buildingMap: BuildingMap;
  onUpdateMap: (newMap: BuildingMap) => void;
  onResetMap: () => void;
}

interface StoreForm {
  name: string;
  code: string;
  category: CategoryType;
  sector: string;
  description: string;
  operatingHours: string;
  phone: string;
  windowName: string;
  notes: string;
  color: string;
}

function formFromUnit(u: StoreUnit): StoreForm {
  return {
    name: u.name,
    code: u.code ?? '',
    category: u.category,
    sector: u.sector ?? '',
    description: u.description ?? '',
    operatingHours: u.operatingHours ?? '',
    phone: u.phone ?? '',
    windowName: u.courierPickup?.windowName ?? '',
    notes: u.courierPickup?.notes ?? '',
    color: u.bgColor || u.color || '#25282e',
  };
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ buildingMap, onUpdateMap, onResetMap }) => {
  const [secao, setSecao] = useState<Secao>('mapa');
  const [activeFloorId, setActiveFloorId] = useState<string>(buildingMap.floors[0]?.id ?? '');
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [editorTool, setEditorTool] = useState<EditorTool>('select');
  const [draftPoints, setDraftPoints] = useState<Point[]>([]);
  const [busca, setBusca] = useState('');
  const [editing, setEditing] = useState<{ id: string; form: StoreForm } | null>(null);

  const selectedUnit = buildingMap.units.find((u) => u.id === selectedUnitId) ?? null;
  const floorName = (id: string) => buildingMap.floors.find((f) => f.id === id)?.name ?? '';

  const semPorta = useMemo(
    () => new Set(buildingMap.units.filter((u) => !resolveUnitDoorNode(buildingMap, u)).map((u) => u.id)),
    [buildingMap],
  );

  // ---------------------------------------------------------------- leitura automática da planta
  const [auto, setAuto] = useState<{ status: string | null; busy: boolean; undo: BuildingMap | null; outlineUnitId: string | null }>({
    status: null,
    busy: false,
    undo: null,
    outlineUnitId: null,
  });
  const pixelsCache = useRef(new Map<string, Pixels>());
  const pixelsFor = async () => {
    const floor = buildingMap.floors.find((f) => f.id === activeFloorId);
    if (!floor?.backgroundImage) throw new Error('Envie a planta deste piso primeiro.');
    const key = `${floor.backgroundImage}|${floor.width}x${floor.height}`;
    const hit = pixelsCache.current.get(key);
    if (hit) return { floor, px: hit };
    const px = await loadPlanPixels(floor.backgroundImage, floor.width, floor.height);
    pixelsCache.current.set(key, px);
    return { floor, px };
  };

  const runTrace = async (point: Point) => {
    setAuto((a) => ({ ...a, busy: true, status: null }));
    try {
      const { floor, px } = await pixelsFor();
      const color = dominantColorNear(px, point);
      if (!color || Math.min(...color) > 240) {
        setAuto((a) => ({ ...a, busy: false, status: 'Esse ponto parece ser loja (área branca). Toque no chão do corredor.' }));
        return;
      }
      const graph = traceCorridors(px, color, { border: Math.round(Math.max(floor.width, floor.height) * 0.03) });
      if (graph.edges.length < 2) {
        setAuto((a) => ({ ...a, busy: false, status: 'Não encontrei corredores com essa cor. Toque numa parte mais larga do corredor.' }));
        return;
      }
      const res = applyTracedCorridors(buildingMap, floor.id, graph);
      setAuto({
        busy: false,
        undo: buildingMap,
        outlineUnitId: null,
        status:
          `Corredores refeitos pela planta: ${res.corridorNodes} pontos e ${res.edges} trechos.` +
          (res.unattached.length ? ` Ficaram sem ligação (ligue à mão): ${res.unattached.join(', ')}.` : ' Tudo ligado.'),
      });
      onUpdateMap(res.map);
      setEditorTool('select');
    } catch (err) {
      setAuto((a) => ({ ...a, busy: false, status: err instanceof Error ? err.message : 'Falha ao ler a planta.' }));
    }
  };

  const runOutline = async (point: Point) => {
    setAuto((a) => ({ ...a, busy: true, status: null }));
    try {
      const { px } = await pixelsFor();
      const poly = outlineAt(px, point);
      if (!poly) {
        setAuto((a) => ({ ...a, busy: false, status: 'Não achei o contorno aqui. Toque no meio da loja, longe do nome e das linhas.' }));
        return;
      }
      const target = auto.outlineUnitId ? buildingMap.units.find((u) => u.id === auto.outlineUnitId) : undefined;
      if (target) {
        const reshaped = { ...buildingMap, units: buildingMap.units.map((u) => (u.id === target.id ? { ...u, polygon: poly } : u)) };
        onUpdateMap(connectUnitDoor(reshaped, target.id) ?? reshaped);
        setAuto({ busy: false, undo: buildingMap, outlineUnitId: null, status: `Contorno de ${target.name} ajustado pela planta.` });
        setEditorTool('select');
        return;
      }
      setDraftPoints(poly);
      setEditorTool('draw_unit');
      setAuto((a) => ({ ...a, busy: false, status: 'Contorno pronto. Confira e clique em “Concluir loja”.' }));
    } catch (err) {
      setAuto((a) => ({ ...a, busy: false, status: err instanceof Error ? err.message : 'Falha ao ler a planta.' }));
    }
  };

  const handleAddPointToDraft = (point: Point) => {
    if (auto.busy) return;
    if (editorTool === 'trace') {
      void runTrace(point);
      return;
    }
    if (editorTool === 'outline') {
      void runOutline(point);
      return;
    }
    if (editorTool === 'draw_unit') {
      setDraftPoints((prev) => [...prev, point]);
    } else if (editorTool === 'add_node') {
      const node: WayNode = { id: `node-${Date.now()}`, floorId: activeFloorId, x: point.x, y: point.y, type: 'corridor' };
      onUpdateMap({ ...buildingMap, nodes: [...buildingMap.nodes, node] });
    }
  };

  const handleCanvasNodeClick = (clickedId: string) => {
    if (editorTool !== 'add_edge' || !selectedNodeId || selectedNodeId === clickedId) {
      setSelectedNodeId(clickedId);
      setSelectedUnitId(null);
      return;
    }
    const a = buildingMap.nodes.find((n) => n.id === selectedNodeId);
    const b = buildingMap.nodes.find((n) => n.id === clickedId);
    const exists = buildingMap.edges.some((e) => (e.nodeA === selectedNodeId && e.nodeB === clickedId) || (e.nodeA === clickedId && e.nodeB === selectedNodeId));
    if (a && b && a.floorId === b.floorId && !exists) {
      const mpp = metersPerPixel(buildingMap.floors.find((f) => f.id === a.floorId));
      const edge: WayEdge = {
        id: `edge-${Date.now()}`,
        floorId: a.floorId,
        nodeA: a.id,
        nodeB: b.id,
        distance: Math.max(0.1, Math.round(Math.hypot(a.x - b.x, a.y - b.y) * mpp * 10) / 10),
        accessible: true,
      };
      onUpdateMap({ ...buildingMap, edges: [...buildingMap.edges, edge] });
    }
    // encadeia: o ponto clicado vira a origem da próxima ligação
    setSelectedNodeId(clickedId);
  };

  const saveStore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.form.name.trim()) return;
    const f = editing.form;
    onUpdateMap({
      ...buildingMap,
      units: buildingMap.units.map((u) =>
        u.id === editing.id
          ? {
              ...u,
              name: f.name.trim(),
              code: f.code.trim() || undefined,
              category: f.category,
              sector: f.sector.trim() || undefined,
              description: f.description.trim() || undefined,
              operatingHours: f.operatingHours.trim() || undefined,
              phone: f.phone.trim() || undefined,
              courierPickup:
                f.windowName.trim() || f.notes.trim()
                  ? { isRestricted: u.courierPickup?.isRestricted ?? false, windowName: f.windowName.trim() || undefined, notes: f.notes.trim() || undefined }
                  : undefined,
              color: f.color,
              bgColor: f.color,
            }
          : u,
      ),
    });
    setEditing(null);
  };

  const deleteStore = (u: StoreUnit) => {
    if (!confirm(`Remover a loja "${u.name}" do mapa?`)) return;
    onUpdateMap({ ...buildingMap, units: buildingMap.units.filter((x) => x.id !== u.id) });
  };

  const setField = <K extends keyof StoreForm>(key: K, value: StoreForm[K]) =>
    setEditing((prev) => (prev ? { ...prev, form: { ...prev.form, [key]: value } } : prev));

  const q = busca.trim().toLowerCase();
  const lojas = buildingMap.units.filter((u) => !q || u.name.toLowerCase().includes(q) || (u.code ?? '').toLowerCase().includes(q));

  return (
    <div className="flex h-full min-h-0">
      <nav className="flex w-[200px] shrink-0 flex-col gap-0.5 border-r border-linha p-3" aria-label="Seções">
        {SECOES.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSecao(s.id)}
            aria-current={secao === s.id ? 'page' : undefined}
            className={`flex h-10 items-center gap-2.5 rounded-[8px] px-3 text-left text-[14px] font-medium transition-colors ${
              secao === s.id ? 'bg-asfalto text-white' : 'text-grafite hover:bg-linha hover:text-asfalto'
            }`}
          >
            <s.icon size={17} />
            <span className="truncate">{s.label}</span>
            {s.id === 'lojas' && semPorta.size > 0 && <span className="num ml-auto rounded-full bg-alerta px-1.5 text-[11px] font-bold text-white">{semPorta.size}</span>}
          </button>
        ))}
      </nav>

      <div className="min-w-0 flex-1 overflow-hidden">
        {secao === 'mapa' && (
          <div className="flex h-full">
            <div className="min-w-0 flex-1 p-4">
              <InteractiveMapCanvas
                variant="editor"
                buildingMap={buildingMap}
                activeFloorId={activeFloorId}
                routeResult={null}
                selectedUnitId={selectedUnitId}
                onSelectUnit={(u) => {
                  setSelectedUnitId(u?.id ?? null);
                  setSelectedNodeId(null);
                }}
                isEditorMode
                editorTool={editorTool}
                draftPoints={draftPoints}
                onAddPointToDraft={handleAddPointToDraft}
                onCanvasNodeClick={handleCanvasNodeClick}
                selectedNodeId={selectedNodeId}
              />
            </div>
            <aside className="w-[340px] shrink-0 border-l border-linha">
              <MapStudioEditor
                buildingMap={buildingMap}
                onUpdateMap={onUpdateMap}
                activeFloorId={activeFloorId}
                onFloorChange={setActiveFloorId}
                selectedUnit={selectedUnit}
                onSelectUnit={(u) => setSelectedUnitId(u?.id ?? null)}
                onEditUnit={(u) => setEditing({ id: u.id, form: formFromUnit(u) })}
                selectedNodeId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
                editorTool={editorTool}
                setEditorTool={(t) => {
                  setEditorTool(t);
                  if (t !== 'draw_unit') setDraftPoints([]);
                  if (t !== 'outline') setAuto((a) => ({ ...a, outlineUnitId: null }));
                }}
                draftPoints={draftPoints}
                onClearDraftPoints={() => setDraftPoints([])}
                onDiscard={onResetMap}
                autoStatus={auto.status}
                autoBusy={auto.busy}
                onUndoAuto={
                  auto.undo
                    ? () => {
                        onUpdateMap(auto.undo as BuildingMap);
                        setAuto({ status: 'Desfeito: o mapa voltou como estava.', busy: false, undo: null, outlineUnitId: null });
                      }
                    : null
                }
                onOutlineUnit={(unitId) => {
                  setAuto((a) => ({ ...a, outlineUnitId: unitId, status: 'Toque dentro desta loja na planta.' }));
                  setEditorTool('outline');
                }}
              />
            </aside>
          </div>
        )}

        {secao === 'lojas' && (
          <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-[920px] px-6 py-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="titulo text-[34px]">Lojas</h1>
                  <p className="num mt-1 text-[15px] text-grafite">
                    {buildingMap.units.length} no mapa
                    {semPorta.size > 0 ? ` · ${semPorta.size} sem ligação ao corredor` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="relative block w-56">
                    <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-concreto" />
                    <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar loja" aria-label="Buscar loja" className="campo pl-9" />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setSecao('mapa');
                      setEditorTool('draw_unit');
                    }}
                    className="btn btn-asfalto"
                  >
                    <Plus size={18} /> Desenhar loja
                  </button>
                </div>
              </div>

              {lojas.length === 0 ? (
                <div className="cartao mt-6 px-8 py-14 text-center">
                  <p className="text-[16px] font-semibold">{q ? 'Nenhuma loja encontrada' : 'Nenhuma loja no mapa'}</p>
                  <p className="mt-1 text-[14px] text-concreto">{q ? `Nada corresponde a “${busca.trim()}”.` : 'Desenhe a primeira loja sobre a planta.'}</p>
                </div>
              ) : (
                <ul className="cartao mt-6 divide-y divide-linha overflow-hidden">
                  {lojas.map((u) => (
                    <li key={u.id} className="flex items-center gap-4 px-4 py-3">
                      <Monograma nome={u.name} cor={u.bgColor || u.color} tamanho={40} />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 truncate text-[15px] font-semibold">
                          {u.name}
                          {semPorta.has(u.id) && <span className="etiqueta etiqueta-alerta">Sem ligação ao corredor</span>}
                        </p>
                        <p className="truncate text-[13px] text-concreto">
                          {[u.code, CATEGORY_LABEL[u.category], floorName(u.floorId), u.sector].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <p className="hidden max-w-[220px] truncate text-[13px] text-grafite lg:block">{u.courierPickup?.windowName || u.courierPickup?.notes || ''}</p>
                      <button type="button" onClick={() => setEditing({ id: u.id, form: formFromUnit(u) })} className="btn-icone" aria-label={`Editar ${u.name}`}>
                        <Pencil size={17} />
                      </button>
                      <button type="button" onClick={() => deleteStore(u)} className="btn-icone text-alerta" aria-label={`Remover ${u.name}`}>
                        <Trash2 size={17} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {secao === 'placas' && (
          <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-[720px] px-6 py-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="titulo text-[34px]">Placas</h1>
                  <p className="mt-1 text-[15px] text-grafite">Uma placa por entrada. O QR abre o mapa já posicionado naquele ponto.</p>
                </div>
                <button type="button" onClick={() => window.print()} className="btn btn-asfalto">
                  <Printer size={18} /> Imprimir
                </button>
              </div>
              <div className="cartao mt-6 px-5 py-1">
                <PlatesList mall={buildingMap} />
              </div>
              <p className="nota mt-4">As placas só funcionam para o público depois que o mapa for publicado.</p>
            </div>
          </div>
        )}

        {secao === 'dados' && (
          <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-[720px] px-6 py-8">
              <h1 className="titulo text-[34px]">Dados do shopping</h1>
              <div className="cartao mt-6 space-y-4 p-5">
                <label className="block">
                  <span className="rotulo-campo">Nome</span>
                  <input value={buildingMap.name} onChange={(e) => onUpdateMap({ ...buildingMap, name: e.target.value })} className="campo" />
                </label>
                <label className="block">
                  <span className="rotulo-campo">Endereço</span>
                  <input value={buildingMap.address ?? ''} onChange={(e) => onUpdateMap({ ...buildingMap, address: e.target.value })} className="campo" />
                </label>
                <div className="grid grid-cols-[1fr_88px] gap-3">
                  <label className="block">
                    <span className="rotulo-campo">Cidade</span>
                    <input value={buildingMap.city ?? ''} onChange={(e) => onUpdateMap({ ...buildingMap, city: e.target.value || undefined })} className="campo" />
                  </label>
                  <label className="block">
                    <span className="rotulo-campo">UF</span>
                    <input value={buildingMap.state ?? ''} maxLength={2} onChange={(e) => onUpdateMap({ ...buildingMap, state: e.target.value.toUpperCase() || undefined })} className="campo uppercase" />
                  </label>
                </div>
              </div>

              <h2 className="rotulo mb-2 mt-8">Localização</h2>
              <div className="cartao p-5">
                <LocationEditor map={buildingMap} onChange={(location) => onUpdateMap({ ...buildingMap, location })} />
              </div>

              <h2 className="rotulo mb-2 mt-8">Pisos</h2>
              <ul className="cartao divide-y divide-linha">
                {buildingMap.floors.map((f) => (
                  <li key={f.id} className="px-5 py-3">
                    <div className="flex items-center gap-4">
                    <span className="num flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-asfalto text-[15px] font-bold text-white">{f.shortName || '–'}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-semibold">{f.name}</p>
                      <p className="num text-[13px] text-concreto">
                        {f.width} × {f.height} px · {f.backgroundImage ? 'com planta' : 'sem planta'}
                      </p>
                    </div>
                    <span className={`etiqueta ${f.scaleCalibrated ? 'etiqueta-saida' : 'etiqueta-alerta'}`}>
                      {f.scaleCalibrated ? `${f.metersPerPixel?.toFixed(3)} m/px` : 'Escala não calibrada'}
                    </span>
                    </div>
                    <FloorNorthEditor
                      map={buildingMap}
                      floor={f}
                      onChange={(northDeg) =>
                        onUpdateMap({ ...buildingMap, floors: buildingMap.floors.map((x) => (x.id === f.id ? { ...x, northDeg } : x)) })
                      }
                    />
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[13px] text-concreto">
                A escala é calibrada em “Validar e publicar”. O norte de cada piso faz a seta do modo imersivo apontar para o caminho real; sem ele, a
                seta mostra só a próxima manobra.
              </p>
            </div>
          </div>
        )}

        {secao === 'indicadores' && (
          <div className="flex h-full items-center justify-center px-6">
            <div className="max-w-[440px] text-center">
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-[12px] bg-trilho text-grafite">
                <BarChart3 size={28} />
              </span>
              <h1 className="titulo mt-5 text-[30px]">Ainda sem medições</h1>
              <p className="mt-2 text-[15px] text-grafite">
                Tempo da cancela ao balcão, rotas por dia e lojas mais procuradas aparecem aqui quando a coleta de rotas for ativada neste shopping.
                Nada é exibido antes de existir dado real.
              </p>
            </div>
          </div>
        )}
      </div>

      {editing && (
        <div className="modal-fundo">
          <form onSubmit={saveStore} role="dialog" aria-label="Editar loja" className="modal max-w-[520px]">
            <header className="flex items-start justify-between gap-4 px-6 pt-6">
              <div>
                <p className="rotulo">Loja</p>
                <h2 className="titulo mt-1 text-[26px]">{editing.form.name || 'Editar loja'}</h2>
              </div>
              <button type="button" onClick={() => setEditing(null)} aria-label="Fechar" className="btn-icone -mr-2 -mt-2">
                <X size={20} />
              </button>
            </header>

            <div className="space-y-4 px-6 py-5">
              <label className="block">
                <span className="rotulo-campo">Nome</span>
                <input required value={editing.form.name} onChange={(e) => setField('name', e.target.value)} className="campo" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="rotulo-campo">Número</span>
                  <input value={editing.form.code} onChange={(e) => setField('code', e.target.value)} placeholder="Loja 210" className="campo" />
                </label>
                <label className="block">
                  <span className="rotulo-campo">Categoria</span>
                  <select value={editing.form.category} onChange={(e) => setField('category', e.target.value as CategoryType)} className="campo">
                    {(Object.keys(CATEGORY_LABEL) as CategoryType[]).map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <label className="block">
                  <span className="rotulo-campo">Setor ou ala</span>
                  <input value={editing.form.sector} onChange={(e) => setField('sector', e.target.value)} className="campo" />
                </label>
                <label className="block">
                  <span className="rotulo-campo">Cor</span>
                  <input type="color" value={editing.form.color} onChange={(e) => setField('color', e.target.value)} className="h-11 w-14 cursor-pointer rounded-[10px] border border-linha-forte bg-papel p-1" />
                </label>
              </div>

              <fieldset className="space-y-3 rounded-[12px] bg-piso p-4">
                <legend className="rotulo px-1">Retirada (entregadores)</legend>
                <label className="block">
                  <span className="rotulo-campo">Balcão</span>
                  <input value={editing.form.windowName} onChange={(e) => setField('windowName', e.target.value)} placeholder="Ex.: Balcão lateral" className="campo bg-papel" />
                </label>
                <label className="block">
                  <span className="rotulo-campo">Orientações</span>
                  <input value={editing.form.notes} onChange={(e) => setField('notes', e.target.value)} placeholder="Ex.: Interfone na porta dos fundos" className="campo bg-papel" />
                </label>
              </fieldset>

              <label className="block">
                <span className="rotulo-campo">Descrição (visitantes)</span>
                <textarea rows={2} value={editing.form.description} onChange={(e) => setField('description', e.target.value)} className="campo resize-none" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="rotulo-campo">Horário</span>
                  <input value={editing.form.operatingHours} onChange={(e) => setField('operatingHours', e.target.value)} placeholder="Seg a sáb, 10h às 22h" className="campo" />
                </label>
                <label className="block">
                  <span className="rotulo-campo">Telefone</span>
                  <input value={editing.form.phone} onChange={(e) => setField('phone', e.target.value)} inputMode="tel" className="campo" />
                </label>
              </div>
            </div>

            <footer className="flex justify-end gap-2 border-t border-linha px-6 py-4">
              <button type="button" onClick={() => setEditing(null)} className="btn btn-contorno">
                Cancelar
              </button>
              <button type="submit" className="btn btn-asfalto">
                Salvar
              </button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
};
