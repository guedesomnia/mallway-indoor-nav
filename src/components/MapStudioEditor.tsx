import React, { useMemo, useState } from 'react';
import { Download, ImagePlus, Link2, MapPin, MousePointer2, PenLine, RotateCcw, ScanSearch, Shapes, Trash2, Upload, X } from 'lucide-react';
import { connectUnitDoor, edgesCrossingUnits } from '../utils/planTrace';
import { adminApi } from '../api/admin';
import { ApiError } from '../api/http';
import type { BuildingMap, CategoryType, Point, StoreUnit, WayNode, WayNodeType } from '../types/map';
import { resolveUnitDoorNode } from '../utils/mapRules';
import { CATEGORY_LABEL } from '../ui/kit';

export type EditorTool = 'select' | 'draw_unit' | 'add_node' | 'add_edge' | 'trace' | 'outline';

interface MapStudioEditorProps {
  buildingMap: BuildingMap;
  onUpdateMap: (newMap: BuildingMap) => void;
  activeFloorId: string;
  onFloorChange: (floorId: string) => void;
  selectedUnit: StoreUnit | null;
  onSelectUnit: (unit: StoreUnit | null) => void;
  onEditUnit: (unit: StoreUnit) => void;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  editorTool: EditorTool;
  setEditorTool: (tool: EditorTool) => void;
  draftPoints: Point[];
  onClearDraftPoints: () => void;
  onDiscard: () => void;
  /** Leitura automática da planta (corredores e contorno de loja). */
  autoStatus: string | null;
  autoBusy: boolean;
  onUndoAuto: (() => void) | null;
  onOutlineUnit: (unitId: string) => void;
}

const AUTO_HINT: Partial<Record<EditorTool, string>> = {
  trace: 'Toque no chão de um corredor na planta. O app segue essa cor e refaz os corredores deste piso; entradas, placas, escadas e portas são religadas.',
  outline: 'Toque dentro da loja na planta, longe do nome. O contorno sai do desenho da planta.',
};

const TOOLS: { id: EditorTool; label: string; icon: typeof MapPin; hint: string }[] = [
  { id: 'select', label: 'Selecionar', icon: MousePointer2, hint: 'Clique numa loja ou num ponto para ver e editar. Arraste para mover o mapa.' },
  { id: 'draw_unit', label: 'Loja', icon: PenLine, hint: 'Clique nos cantos da loja. Comece pela porta: o primeiro canto vira a entrada da loja.' },
  { id: 'add_node', label: 'Ponto', icon: MapPin, hint: 'Clique nos corredores por onde as pessoas passam: cruzamentos, portas e entradas.' },
  { id: 'add_edge', label: 'Ligar', icon: Link2, hint: 'Clique em um ponto e depois em outro para criar o corredor entre eles.' },
];

const NODE_TYPE_LABEL: Record<WayNodeType, string> = {
  corridor: 'Corredor',
  entrance: 'Entrada',
  courier_parking: 'Ponto de entregadores',
  qr_anchor: 'Placa de QR (ponto-chave)',
  dock: 'Doca',
  vertical_connector: 'Acesso entre pisos',
};

export const MapStudioEditor: React.FC<MapStudioEditorProps> = ({
  buildingMap,
  onUpdateMap,
  activeFloorId,
  onFloorChange,
  selectedUnit,
  onSelectUnit,
  onEditUnit,
  selectedNodeId,
  onSelectNode,
  editorTool,
  setEditorTool,
  draftPoints,
  onClearDraftPoints,
  onDiscard,
  autoStatus,
  autoBusy,
  onUndoAuto,
  onOutlineUnit,
}) => {
  const [isStoreModalOpen, setIsStoreModalOpen] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreCode, setNewStoreCode] = useState('');
  const [newStoreCategory, setNewStoreCategory] = useState<CategoryType>('food');
  const [newStoreWindow, setNewStoreWindow] = useState('');
  const [uploading, setUploading] = useState(false);

  const floor = buildingMap.floors.find((f) => f.id === activeFloorId) ?? buildingMap.floors[0];
  const selectedNode = selectedNodeId ? buildingMap.nodes.find((n) => n.id === selectedNodeId) : undefined;
  const floorNodes = buildingMap.nodes.filter((n) => n.floorId === activeFloorId);
  const tool = TOOLS.find((t) => t.id === editorTool) ?? TOOLS[0];
  const hint = AUTO_HINT[editorTool] ?? tool.hint;
  // Conferência ao vivo: corredor que atravessa loja = rota errada para o visitante.
  const crossings = useMemo(() => edgesCrossingUnits(buildingMap).filter((c) => c.edge.floorId === activeFloorId), [buildingMap, activeFloorId]);
  const crossedStores = [...new Set(crossings.map((c) => c.unit.name))];

  // A planta vai para o servidor (convertida para WebP e com nome por hash). Nunca embutida no JSON do mapa.
  // PDF com várias páginas: a equipe escolhe qual página é este piso.
  const [pdfChoice, setPdfChoice] = useState<{ file: File; pages: number } | null>(null);

  const uploadPlan = async (source: File, pdfPage?: number) => {
    setUploading(true);
    setPdfChoice(null);
    try {
      const file = pdfPage ? await (await import('../utils/planFile')).renderPdfPage(source, pdfPage) : source;
      const res = await adminApi.uploadImage(buildingMap.id, file);
      // Piso ainda sem desenho: a área do mapa assume a proporção exata da planta (nada distorce).
      const empty = !buildingMap.nodes.some((n) => n.floorId === activeFloorId) && !buildingMap.units.some((u) => u.floorId === activeFloorId);
      const k = 1000 / Math.max(res.width, res.height);
      onUpdateMap({
        ...buildingMap,
        floors: buildingMap.floors.map((f) =>
          f.id === activeFloorId
            ? {
                ...f,
                backgroundImage: res.url,
                backgroundOpacity: f.backgroundOpacity ?? 0.95,
                ...(empty ? { width: Math.round(res.width * k), height: Math.round(res.height * k) } : {}),
              }
            : f,
        ),
      });
      if (!empty && floor && Math.abs(res.width / res.height / (floor.width / floor.height) - 1) > 0.03) {
        alert('Atenção: a proporção desta planta é diferente da área já desenhada. Confira se lojas e corredores continuam no lugar.');
      }
    } catch (err) {
      alert(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Falha ao enviar a planta.');
    } finally {
      setUploading(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || uploading) return;
    const planFile = await import('../utils/planFile');
    if (!planFile.isPdf(file)) return uploadPlan(file);
    try {
      setUploading(true);
      const pages = await planFile.pdfPageCount(file);
      setUploading(false);
      if (pages <= 1) return uploadPlan(file, 1);
      setPdfChoice({ file, pages });
    } catch {
      setUploading(false);
      alert('Não foi possível abrir este PDF. Ele pode estar protegido por senha ou corrompido.');
    }
  };

  const handleSaveStore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStoreName.trim() || draftPoints.length < 3) return;
    const stamp = Date.now();
    const door = { ...draftPoints[0] };
    const unit: StoreUnit = {
      id: `unit-${stamp}`,
      floorId: activeFloorId,
      name: newStoreName.trim(),
      code: newStoreCode.trim() || undefined,
      category: newStoreCategory,
      polygon: [...draftPoints],
      door,
      doorNodeId: `node-${stamp}`,
      courierPickup: newStoreWindow.trim() ? { isRestricted: false, windowName: newStoreWindow.trim() } : undefined,
    };
    // Já existe corredor neste piso? A porta liga sozinha ao corredor em frente à loja.
    const linked = connectUnitDoor({ ...buildingMap, units: [...buildingMap.units, { ...unit, doorNodeId: undefined }] }, unit.id);
    onClearDraftPoints();
    setIsStoreModalOpen(false);
    setNewStoreName('');
    setNewStoreCode('');
    setNewStoreWindow('');
    if (linked) {
      onUpdateMap(linked);
      setEditorTool('select');
      return;
    }
    const node: WayNode = { id: `node-${stamp}`, floorId: activeFloorId, x: door.x, y: door.y, type: 'corridor', label: `Porta ${unit.name}` };
    onUpdateMap({ ...buildingMap, units: [...buildingMap.units, unit], nodes: [...buildingMap.nodes, node] });
    setEditorTool('add_edge'); // próximo passo natural: ligar a porta ao corredor
    onSelectNode(node.id);
  };

  const updateNode = (patch: Partial<WayNode>) => {
    if (!selectedNode) return;
    onUpdateMap({ ...buildingMap, nodes: buildingMap.nodes.map((n) => (n.id === selectedNode.id ? { ...n, ...patch } : n)) });
  };

  const deleteNode = () => {
    if (!selectedNode) return;
    const edges = buildingMap.edges.filter((ed) => ed.nodeA === selectedNode.id || ed.nodeB === selectedNode.id).length;
    if (!confirm(`Apagar este ponto${edges ? ` e ${edges} ${edges === 1 ? 'ligação' : 'ligações'}` : ''}?`)) return;
    onUpdateMap({
      ...buildingMap,
      nodes: buildingMap.nodes.filter((n) => n.id !== selectedNode.id),
      edges: buildingMap.edges.filter((ed) => ed.nodeA !== selectedNode.id && ed.nodeB !== selectedNode.id),
      units: buildingMap.units.map((u) => (u.doorNodeId === selectedNode.id ? { ...u, doorNodeId: undefined } : u)),
      verticalConnectors: buildingMap.verticalConnectors.map((vc) => ({ ...vc, connections: vc.connections.filter((c) => c.nodeId !== selectedNode.id) })),
    });
    onSelectNode(null);
  };

  const deleteUnit = () => {
    if (!selectedUnit) return;
    if (!confirm(`Remover a loja "${selectedUnit.name}" do mapa?`)) return;
    onUpdateMap({ ...buildingMap, units: buildingMap.units.filter((u) => u.id !== selectedUnit.id) });
    onSelectUnit(null);
  };

  const setUnitDoor = (nodeId: string) => {
    if (!selectedUnit) return;
    const node = buildingMap.nodes.find((n) => n.id === nodeId);
    const next = { ...selectedUnit, doorNodeId: nodeId || undefined, door: node ? { x: node.x, y: node.y } : selectedUnit.door };
    onUpdateMap({ ...buildingMap, units: buildingMap.units.map((u) => (u.id === selectedUnit.id ? next : u)) });
    onSelectUnit(next);
  };

  const handleExportJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(buildingMap, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${buildingMap.id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (Array.isArray(parsed.floors) && Array.isArray(parsed.units) && Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
          if (confirm(`Substituir TODO o mapa atual por "${parsed.name ?? file.name}"? Dá para desfazer recarregando do servidor antes de publicar.`)) {
            onUpdateMap({ ...parsed, id: buildingMap.id });
          }
        } else {
          alert('Este arquivo não é um mapa válido (faltam pisos, lojas, pontos ou conexões).');
        }
      } catch {
        alert('Arquivo JSON inválido.');
      }
    };
    reader.readAsText(file);
  };

  const unitDoor = selectedUnit ? resolveUnitDoorNode(buildingMap, selectedUnit) : null;

  return (
    <div className="flex h-full flex-col bg-papel">
      <div className="space-y-3 border-b border-linha p-4">
        <div className="segmentado" role="group" aria-label="Ferramenta">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" aria-pressed={editorTool === t.id} onClick={() => setEditorTool(t.id)} title={t.label} className="!h-11 flex-col !gap-0.5 !text-[11px]">
              <t.icon size={16} />
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-[13px] leading-snug text-grafite">{hint}</p>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <section>
          <h3 className="rotulo mb-2">Piso</h3>
          <select value={activeFloorId} onChange={(e) => onFloorChange(e.target.value)} className="campo campo-sm" aria-label="Piso">
            {buildingMap.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className={`etiqueta ${floor?.scaleCalibrated ? 'etiqueta-saida' : 'etiqueta-alerta'}`}>
              {floor?.scaleCalibrated ? `Escala ${floor.metersPerPixel?.toFixed(3)} m/px` : 'Escala não calibrada'}
            </span>
            <label className={`btn btn-sm btn-contorno cursor-pointer ${uploading ? 'pointer-events-none opacity-50' : ''}`}>
              <ImagePlus size={14} />
              {uploading ? 'Enviando…' : floor?.backgroundImage ? 'Trocar planta' : 'Enviar planta'}
              <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" onChange={handleImageUpload} className="hidden" />
            </label>
          </div>
          {pdfChoice && (
            <div className="mt-3 rounded-[10px] border border-linha p-3">
              <p className="text-[13px] font-semibold">Qual página do PDF é o piso {floor?.shortName}?</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Array.from({ length: Math.min(pdfChoice.pages, 20) }, (_, i) => (
                  <button key={i} type="button" onClick={() => void uploadPlan(pdfChoice.file, i + 1)} className="btn btn-sm btn-contorno num min-w-9">
                    {i + 1}
                  </button>
                ))}
                <button type="button" onClick={() => setPdfChoice(null)} className="btn btn-sm btn-fantasma">
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </section>

        <section>
          <h3 className="rotulo mb-2">Ler a planta</h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!floor?.backgroundImage || autoBusy}
              aria-pressed={editorTool === 'trace'}
              onClick={() => setEditorTool(editorTool === 'trace' ? 'select' : 'trace')}
              className={`btn btn-sm ${editorTool === 'trace' ? 'btn-asfalto' : 'btn-contorno'}`}
            >
              <ScanSearch size={14} /> Detectar corredores
            </button>
            <button
              type="button"
              disabled={!floor?.backgroundImage || autoBusy}
              aria-pressed={editorTool === 'outline'}
              onClick={() => setEditorTool(editorTool === 'outline' ? 'select' : 'outline')}
              className={`btn btn-sm ${editorTool === 'outline' ? 'btn-asfalto' : 'btn-contorno'}`}
            >
              <Shapes size={14} /> Contornar loja
            </button>
          </div>
          {!floor?.backgroundImage && <p className="mt-2 text-[12px] text-concreto">Envie a planta deste piso para usar a leitura automática.</p>}
          {autoBusy && <p className="mt-2 text-[13px] font-medium text-grafite">Lendo a planta…</p>}
          {autoStatus && !autoBusy && <p className="nota mt-2">{autoStatus}</p>}
          {onUndoAuto && !autoBusy && (
            <button type="button" onClick={onUndoAuto} className="btn btn-sm btn-fantasma mt-1">
              <RotateCcw size={14} /> Voltar como estava
            </button>
          )}
        </section>

        {crossings.length > 0 && (
          <p className="aviso" role="status">
            {crossings.length} {crossings.length === 1 ? 'trecho de corredor passa' : 'trechos de corredor passam'} por dentro de{' '}
            {crossedStores.length === 1 ? 'uma loja' : `${crossedStores.length} lojas`} ({crossedStores.slice(0, 4).join(', ')}
            {crossedStores.length > 4 ? '…' : ''}). A rota vai mostrar o caminho atravessando a loja: use “Detectar corredores” ou mova os pontos.
          </p>
        )}

        {editorTool === 'draw_unit' && (
          <section className="rounded-[12px] bg-faixa-clara p-3">
            <p className="num text-[14px] font-semibold text-asfalto">
              {draftPoints.length} {draftPoints.length === 1 ? 'canto marcado' : 'cantos marcados'}
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={draftPoints.length === 0} onClick={onClearDraftPoints} className="btn btn-sm btn-contorno">
                Limpar
              </button>
              <button type="button" disabled={draftPoints.length < 3} onClick={() => setIsStoreModalOpen(true)} className="btn btn-sm btn-asfalto flex-1">
                Concluir loja
              </button>
            </div>
          </section>
        )}

        {selectedNode && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="rotulo">Ponto selecionado</h3>
              <button type="button" onClick={() => onSelectNode(null)} className="text-[12px] font-medium text-concreto hover:text-asfalto">
                Fechar
              </button>
            </div>
            <div className="space-y-3">
              <label className="block">
                <span className="rotulo-campo">Nome (aparece nas instruções)</span>
                <input value={selectedNode.label ?? ''} onChange={(e) => updateNode({ label: e.target.value || undefined })} placeholder="Ex.: Entrada Rua A, Cruzamento norte" className="campo campo-sm" />
              </label>
              <label className="block">
                <span className="rotulo-campo">Tipo</span>
                <select value={selectedNode.type} onChange={(e) => updateNode({ type: e.target.value as WayNodeType })} className="campo campo-sm">
                  {(Object.keys(NODE_TYPE_LABEL) as WayNodeType[]).map((t) => (
                    <option key={t} value={t}>
                      {NODE_TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={deleteNode} className="btn btn-sm btn-contorno w-full text-alerta">
                <Trash2 size={14} /> Apagar ponto
              </button>
            </div>
          </section>
        )}

        {selectedUnit && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="rotulo">Loja selecionada</h3>
              <button type="button" onClick={() => onSelectUnit(null)} className="text-[12px] font-medium text-concreto hover:text-asfalto">
                Fechar
              </button>
            </div>
            <p className="text-[16px] font-semibold leading-tight">{selectedUnit.name}</p>
            <p className="text-[13px] text-concreto">{[selectedUnit.code, CATEGORY_LABEL[selectedUnit.category]].filter(Boolean).join(' · ')}</p>
            <label className="mt-3 block">
              <span className="rotulo-campo">Ponto da porta</span>
              <select value={selectedUnit.doorNodeId ?? unitDoor?.id ?? ''} onChange={(e) => setUnitDoor(e.target.value)} className="campo campo-sm">
                <option value="">Nenhum</option>
                {floorNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label || n.id}
                  </option>
                ))}
              </select>
            </label>
            {!unitDoor && <p className="aviso mt-2">Sem ponto de porta, o app não consegue levar ninguém até esta loja.</p>}
            {floor?.backgroundImage && (
              <button type="button" onClick={() => onOutlineUnit(selectedUnit.id)} className="btn btn-sm btn-contorno mt-3 w-full">
                <Shapes size={14} /> Ajustar contorno pela planta
              </button>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => onEditUnit(selectedUnit)} className="btn btn-sm btn-contorno">
                Editar dados
              </button>
              <button type="button" onClick={deleteUnit} className="btn btn-sm btn-contorno text-alerta">
                <Trash2 size={14} /> Remover
              </button>
            </div>
          </section>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 border-t border-linha p-3">
        <label className="btn btn-sm btn-contorno cursor-pointer">
          <Upload size={14} /> Importar
          <input type="file" accept=".json,application/json" onChange={handleImportJson} className="hidden" />
        </label>
        <button type="button" onClick={handleExportJson} className="btn btn-sm btn-contorno">
          <Download size={14} /> Exportar
        </button>
        <button type="button" onClick={onDiscard} className="btn btn-sm btn-contorno" title="Descartar alterações não salvas e recarregar do servidor">
          <RotateCcw size={14} /> Desfazer
        </button>
      </div>

      {isStoreModalOpen && (
        <div className="modal-fundo">
          <form onSubmit={handleSaveStore} role="dialog" aria-label="Nova loja" className="modal max-w-[420px]">
            <header className="flex items-start justify-between gap-4 px-6 pt-6">
              <h2 className="titulo text-[26px]">Nova loja</h2>
              <button type="button" onClick={() => setIsStoreModalOpen(false)} aria-label="Fechar" className="btn-icone -mr-2 -mt-2">
                <X size={20} />
              </button>
            </header>
            <div className="space-y-4 px-6 py-5">
              <label className="block">
                <span className="rotulo-campo">Nome</span>
                <input required autoFocus value={newStoreName} onChange={(e) => setNewStoreName(e.target.value)} className="campo" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="rotulo-campo">Número</span>
                  <input value={newStoreCode} onChange={(e) => setNewStoreCode(e.target.value)} placeholder="Loja 210" className="campo" />
                </label>
                <label className="block">
                  <span className="rotulo-campo">Categoria</span>
                  <select value={newStoreCategory} onChange={(e) => setNewStoreCategory(e.target.value as CategoryType)} className="campo">
                    {(Object.keys(CATEGORY_LABEL) as CategoryType[]).map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="rotulo-campo">Balcão de retirada (opcional)</span>
                <input value={newStoreWindow} onChange={(e) => setNewStoreWindow(e.target.value)} placeholder="Ex.: Balcão lateral" className="campo" />
              </label>
              <p className="nota">Depois de salvar, ligue a porta da loja a um ponto de corredor com a ferramenta “Ligar”.</p>
            </div>
            <footer className="flex justify-end gap-2 border-t border-linha px-6 py-4">
              <button type="button" onClick={() => setIsStoreModalOpen(false)} className="btn btn-contorno">
                Cancelar
              </button>
              <button type="submit" className="btn btn-asfalto">
                Salvar loja
              </button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
};
