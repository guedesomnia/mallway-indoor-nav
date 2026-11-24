import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, Plus, Scan } from 'lucide-react';
import type { BuildingMap, Point, RouteResult, StoreUnit, VerticalType } from '../types/map';
import { useFloorImage } from '../api/planCache';
import { useLightMode } from '../utils/lightMode';
import { metersPerPixel } from '../utils/mapRules';

interface InteractiveMapCanvasProps {
  buildingMap: BuildingMap;
  activeFloorId: string;
  routeResult: RouteResult | null;
  selectedUnitId: string | null;
  onSelectUnit?: (unit: StoreUnit | null) => void;
  startNodeId?: string | null;
  targetNodeId?: string | null;
  /** Nome exibido na etiqueta do destino. */
  targetLabel?: string;
  isEditorMode?: boolean;
  editorTool?: 'select' | 'draw_unit' | 'add_node' | 'add_edge' | 'trace' | 'outline';
  onAddPointToDraft?: (point: Point) => void;
  draftPoints?: Point[];
  onCanvasNodeClick?: (nodeId: string) => void;
  selectedNodeId?: string | null;
  userPosition?: Point | null;
  userHeading?: number;
  autoFollow?: boolean;
  onUserPan?: () => void;
  traversedPath?: Point[];
  remainingPath?: Point[];
  className?: string;
  allowFullscreenToggle?: boolean;
  /** 'nav': mapa do entregador (limpo, sem grafo). 'editor': mostra pontos, conexões e rótulos. */
  variant?: 'nav' | 'editor';
  /** nav: true enquadra a rota inteira; false segue a posição do usuário. */
  overview?: boolean;
  /** nav: incrementar reaplica o enquadramento (ex.: botão "centralizar"). */
  cameraTick?: number;
  /** nav: faixa do topo coberta por outros elementos (a placa de manobra), em px. */
  insetTop?: number;
  /** nav: chamado quando a pessoa pede para ver a rota inteira. */
  onRequestOverview?: () => void;
  /** Minimapa: sem controles nem rótulos, só rota e posição. */
  minimal?: boolean;
}

const INK = '#16181c';
const FAIXA = '#ffc21a';
const MIN_SCALE = 0.2;
const MAX_SCALE = 4;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const pts = (list: Point[]) => list.map((p) => `${p.x},${p.y}`).join(' ');

/** Pictograma de conector desenhado em SVG (centro 0,0, caixa de 26 px). */
function ConnectorGlyph({ type }: { type: VerticalType }) {
  if (type === 'elevator') return <path d="M -5 -2 L 0 -8 L 5 -2 Z M -5 2 L 0 8 L 5 2 Z" fill={INK} />;
  if (type === 'escalator')
    return (
      <g fill="none" stroke={INK} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <path d="M -8 6 L -4 6 L 4 -4 L 8 -4" />
        <path d="M 1 -7 L 5 -7 L 5 -3" />
      </g>
    );
  if (type === 'stairs') return <path d="M -8 7 L -8 3 L -3 3 L -3 -1 L 2 -1 L 2 -5 L 8 -5" fill="none" stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />;
  return <path d="M -8 6 L 8 -4" fill="none" stroke={INK} strokeWidth={2.6} strokeLinecap="round" />;
}

/** Comprimento "redondo" para a barra de escala (1, 2, 5 × 10ⁿ metros). */
function niceMeters(target: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(target, 0.1))));
  const n = target / pow;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * pow;
}

export const InteractiveMapCanvas: React.FC<InteractiveMapCanvasProps> = ({
  buildingMap,
  activeFloorId,
  routeResult,
  selectedUnitId,
  onSelectUnit,
  startNodeId,
  targetNodeId,
  targetLabel,
  isEditorMode = false,
  editorTool = 'select',
  onAddPointToDraft,
  draftPoints = [],
  onCanvasNodeClick,
  selectedNodeId,
  userPosition,
  userHeading = 0,
  autoFollow = false,
  onUserPan,
  traversedPath,
  remainingPath,
  className = '',
  allowFullscreenToggle = true,
  variant = 'editor',
  overview = true,
  cameraTick = 0,
  insetTop = 0,
  onRequestOverview,
  minimal = false,
}) => {
  const isNav = variant === 'nav';
  const currentFloor = buildingMap.floors.find((f) => f.id === activeFloorId) || buildingMap.floors[0];
  const unitsOnFloor = buildingMap.units.filter((u) => u.floorId === activeFloorId);
  const nodesOnFloor = buildingMap.nodes.filter((n) => n.floorId === activeFloorId);
  const edgesOnFloor = buildingMap.edges.filter((e) => e.floorId === activeFloorId);
  const floorW = currentFloor.width || 800;
  const floorH = currentFloor.height || 600;
  const mpp = metersPerPixel(currentFloor);

  const [scale, setScale] = useState<number>(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [hoveredUnit, setHoveredUnit] = useState<StoreUnit | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const pointersMapRef = useRef<Map<number, Point>>(new Map());
  const dragStartRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0 });
  const initialPinchDistanceRef = useRef<number | null>(null);
  const initialPinchScaleRef = useRef<number>(1);
  const dragDistanceMovedRef = useRef<number>(0);
  const wasPannedByUserRef = useRef<boolean>(false);
  const followZoomSetRef = useRef<boolean>(false);

  // No modo leve a planta não é baixada: o mapa vetorial do próprio pacote basta para navegar (o editor sempre mostra).
  const [light] = useLightMode();
  const planSrc = useFloorImage(isNav && light ? undefined : currentFloor.backgroundImage);
  const hasPlan = !!planSrc;

  const routeSegment = routeResult?.floorSegments.find((seg) => seg.floorId === activeFloorId);
  const routePoints = routeSegment && routeSegment.points.length > 1 ? routeSegment.points : null;

  // ---------------------------------------------------------------- enquadramentos
  const fitToView = useCallback(
    (padding = 24) => {
      const el = containerRef.current;
      if (!el) return;
      const sx = ((el.clientWidth || 360) - padding * 2) / floorW;
      const sy = ((el.clientHeight || 500) - padding * 2) / floorH;
      setScale(clamp(Math.min(sx, sy), MIN_SCALE, 1.8));
      setPan({ x: 0, y: 0 });
      wasPannedByUserRef.current = false;
    },
    [floorW, floorH],
  );

  // Editor: enquadra a planta ao abrir ou trocar de piso
  useEffect(() => {
    if (isNav) return;
    const t = setTimeout(() => fitToView(28), 50);
    return () => clearTimeout(t);
  }, [isNav, activeFloorId, buildingMap.id, fitToView]);

  // Navegação · rota inteira: enquadra o trecho deste piso na área visível (abaixo da placa)
  useEffect(() => {
    if (!isNav || !overview) return;
    const el = containerRef.current;
    if (!el) return;
    followZoomSetRef.current = false;
    wasPannedByUserRef.current = false;
    const cw = el.clientWidth || 360;
    const availH = (el.clientHeight || 500) - insetTop;
    const list = routePoints ?? [{ x: 0, y: 0 }, { x: floorW, y: floorH }];
    const xs = list.map((p) => p.x);
    const ys = list.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const bw = Math.max(maxX - minX, 120);
    const bh = Math.max(maxY - minY, 120);
    const s = clamp(Math.min((cw - 96) / bw, (availH - 120) / bh), 0.3, 2.4);
    setScale(s);
    setPan({
      x: Math.round(-((minX + maxX) / 2 - floorW / 2) * s),
      y: Math.round(-((minY + maxY) / 2 - floorH / 2) * s + insetTop / 2),
    });
    // routePoints muda de identidade a cada render; a rota em si é identificada por routeResult + piso
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNav, overview, cameraTick, routeResult, activeFloorId, floorW, floorH, insetTop]);

  // Navegação · seguindo: mantém a pessoa no centro da área visível, num zoom de "quarteirão"
  useEffect(() => {
    if (!isNav || overview || !userPosition || !autoFollow || isDragging) return;
    const el = containerRef.current;
    if (!el) return;
    let s = scale;
    if (!followZoomSetRef.current) {
      followZoomSetRef.current = true;
      s = clamp(((el.clientWidth || 360) / 55) * mpp, 0.7, 2.6); // ~55 m de largura na tela
      if (Math.abs(s - scale) > 0.01) setScale(s);
    }
    wasPannedByUserRef.current = false;
    setPan({
      x: Math.round(-(userPosition.x - floorW / 2) * s),
      y: Math.round(-(userPosition.y - floorH / 2) * s + insetTop / 2),
    });
  }, [isNav, overview, userPosition, autoFollow, isDragging, scale, mpp, floorW, floorH, insetTop, cameraTick]);

  // ---------------------------------------------------------------- zoom e gestos
  const applyZoom = useCallback((delta: number, focalPoint?: { clientX: number; clientY: number }) => {
    setScale((prev) => {
      const next = clamp(Number((prev * (1 + delta)).toFixed(3)), MIN_SCALE, MAX_SCALE);
      if (next === prev) return prev;
      const el = containerRef.current;
      const rect = el?.getBoundingClientRect();
      const cx = focalPoint && rect ? focalPoint.clientX - rect.left - rect.width / 2 : 0;
      const cy = focalPoint && rect ? focalPoint.clientY - rect.top - rect.height / 2 : 0;
      const factor = next / prev;
      setPan((p) => ({ x: Math.round(cx - (cx - p.x) * factor), y: Math.round(cy - (cy - p.y) * factor) }));
      return next;
    });
  }, []);

  const handleWheel = (e: React.WheelEvent) => {
    e.stopPropagation();
    applyZoom(e.deltaY < 0 ? 0.15 : -0.13, { clientX: e.clientX, clientY: e.clientY });
  };

  const markUserPan = () => {
    if (!wasPannedByUserRef.current) {
      wasPannedByUserRef.current = true;
      onUserPan?.();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button') || (e.target as HTMLElement).closest('.hud-control')) return;
    if (isEditorMode && (editorTool === 'draw_unit' || editorTool === 'add_node' || editorTool === 'trace' || editorTool === 'outline')) return;
    try {
      containerRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* captura indisponível */
    }
    pointersMapRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragDistanceMovedRef.current = 0;
    if (pointersMapRef.current.size === 1) {
      dragStartRef.current = { clientX: e.clientX, clientY: e.clientY, panX: pan.x, panY: pan.y };
      setIsDragging(true);
    } else if (pointersMapRef.current.size === 2) {
      const list = Array.from(pointersMapRef.current.values());
      initialPinchDistanceRef.current = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
      initialPinchScaleRef.current = scale;
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersMapRef.current.has(e.pointerId)) return;
    pointersMapRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersMapRef.current.size === 2 && initialPinchDistanceRef.current !== null) {
      const list = Array.from(pointersMapRef.current.values());
      const ratio = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) / initialPinchDistanceRef.current;
      setScale(clamp(Number((initialPinchScaleRef.current * ratio).toFixed(3)), MIN_SCALE, MAX_SCALE));
      markUserPan();
      return;
    }
    if (pointersMapRef.current.size === 1) {
      const dx = e.clientX - dragStartRef.current.clientX;
      const dy = e.clientY - dragStartRef.current.clientY;
      dragDistanceMovedRef.current = Math.max(dragDistanceMovedRef.current, Math.hypot(dx, dy));
      if (dragDistanceMovedRef.current > 4) markUserPan();
      setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersMapRef.current.delete(e.pointerId);
    try {
      containerRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (pointersMapRef.current.size === 0) {
      setIsDragging(false);
      initialPinchDistanceRef.current = null;
    } else if (pointersMapRef.current.size === 1) {
      const rest = Array.from(pointersMapRef.current.values())[0];
      dragStartRef.current = { clientX: rest.x, clientY: rest.y, panX: pan.x, panY: pan.y };
      initialPinchDistanceRef.current = null;
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragDistanceMovedRef.current > 6 || !isEditorMode || !onAddPointToDraft) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * floorW);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * floorH);
    if (x >= 0 && x <= floorW && y >= 0 && y <= floorH) onAddPointToDraft({ x, y });
  };

  // ---------------------------------------------------------------- desenho
  // k converte "px de tela" em unidades do mapa: traços, pinos e rótulos mantêm o tamanho em qualquer zoom.
  const k = 1 / scale;
  const routeToDraw = remainingPath && remainingPath.length > 1 ? remainingPath : routePoints;
  const showStoreLabels = !minimal && (isEditorMode || !hasPlan || scale >= 0.9);
  const targetNode = targetNodeId ? nodesOnFloor.find((n) => n.id === targetNodeId) : undefined;
  const startNode = startNodeId ? nodesOnFloor.find((n) => n.id === startNodeId) : undefined;
  const labelW = targetLabel ? Math.min(220, targetLabel.length * 7.2 + 22) : 0;

  // Escadas, escadas rolantes e elevadores deste piso; os que a rota usa ficam em destaque e nomeados.
  const samePoint = (a: Point | undefined, b: { x: number; y: number }) => !!a && a.x === b.x && a.y === b.y;
  const connectorMarks = nodesOnFloor
    .map((node) => {
      const vc = buildingMap.verticalConnectors.find((c) => c.id === node.connectorId || c.connections.some((cn) => cn.nodeId === node.id));
      if (!vc && node.type !== 'vertical_connector') return null;
      const onRoute = !!routePoints && (samePoint(routePoints[0], node) || samePoint(routePoints[routePoints.length - 1], node));
      return { node, type: (vc?.type ?? 'elevator') as VerticalType, name: vc?.name ?? node.label ?? '', onRoute };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null);

  const scaleBarMeters = niceMeters((72 * mpp) / scale);
  const scaleBarPx = (scaleBarMeters / mpp) * scale;

  return (
    <div
      ref={containerRef}
      className={`relative flex h-full min-h-[320px] w-full select-none items-center justify-center overflow-hidden bg-trilho ${
        isNav ? '' : 'rounded-[14px] shadow-[0_0_0_1px_var(--color-linha)]'
      } ${isFullscreen ? 'fixed inset-0 z-50 min-h-screen rounded-none' : ''} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      style={{ cursor: isDragging ? 'grabbing' : isEditorMode && editorTool !== 'select' ? 'crosshair' : 'grab', touchAction: 'none' }}
    >
      {/* Controles de zoom */}
      {!minimal && (<div
        className="hud-control absolute right-3 z-20 flex flex-col overflow-hidden rounded-[10px] bg-papel shadow-[0_0_0_1px_var(--color-linha-forte)]"
        style={{ top: isNav ? insetTop + 12 : 12 }}
      >
        <button type="button" onClick={() => applyZoom(0.3)} className="flex h-10 w-10 items-center justify-center text-asfalto hover:bg-piso" aria-label="Aproximar">
          <Plus size={18} />
        </button>
        <span className="h-px bg-linha" />
        <button type="button" onClick={() => applyZoom(-0.23)} className="flex h-10 w-10 items-center justify-center text-asfalto hover:bg-piso" aria-label="Afastar">
          <Minus size={18} />
        </button>
        <span className="h-px bg-linha" />
        <button
          type="button"
          onClick={() => (isNav && onRequestOverview ? onRequestOverview() : fitToView(24))}
          className="flex h-10 w-10 items-center justify-center text-asfalto hover:bg-piso"
          aria-label={isNav ? 'Ver a rota inteira' : 'Ver a planta inteira'}
          title={isNav ? 'Ver a rota inteira' : 'Ver a planta inteira'}
        >
          <Scan size={17} />
        </button>
        {!isNav && allowFullscreenToggle && (
          <>
            <span className="h-px bg-linha" />
            <button type="button" onClick={() => setIsFullscreen(!isFullscreen)} className="flex h-10 w-10 items-center justify-center text-asfalto hover:bg-piso" aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}>
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </>
        )}
      </div>)}

      {/* Piso atual (editor) */}
      {!isNav && (
        <div className="hud-control absolute left-3 top-3 z-20 flex h-8 items-center gap-2 rounded-[8px] bg-papel px-3 text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-linha-forte)]">
          {currentFloor.name}
          <span className="num font-medium text-concreto">{Math.round(scale * 100)}%</span>
        </div>
      )}

      {/* Barra de escala: só quando a escala do piso foi medida */}
      {currentFloor.scaleCalibrated && !minimal && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-col items-start gap-0.5">
          <span className="num rounded-[4px] bg-papel/85 px-1 text-[11px] font-semibold text-grafite">{scaleBarMeters} m</span>
          <span className="block h-1.5 border-x-2 border-b-2 border-asfalto" style={{ width: Math.round(scaleBarPx) }} />
        </div>
      )}

      <svg
        id="map-canvas-svg"
        width={floorW}
        height={floorH}
        viewBox={`0 0 ${floorW} ${floorH}`}
        onClick={handleCanvasClick}
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
          transformOrigin: 'center center',
          transition: isDragging ? 'none' : 'transform 0.22s cubic-bezier(0.23, 1, 0.32, 1)',
          willChange: 'transform',
        }}
        className="pointer-events-auto shrink-0 overflow-visible"
      >
        {/* Piso */}
        <rect width={floorW} height={floorH} rx={10} fill={hasPlan ? '#ffffff' : '#eceae4'} stroke="rgba(22,24,28,0.16)" strokeWidth={1.5 * k} />

        {/* Planta enviada: fica em segundo plano (dessaturada na navegação) para a rota se destacar */}
        {hasPlan && (
          <image
            href={planSrc}
            x="0"
            y="0"
            width={floorW}
            height={floorH}
            opacity={isNav ? 0.6 : currentFloor.backgroundOpacity ?? 0.95}
            preserveAspectRatio="xMidYMid slice"
            style={isNav ? { filter: 'grayscale(1) contrast(0.95) brightness(1.04)' } : undefined}
          />
        )}

        {/* Sem planta: o app desenha os corredores como caminhos largos, a partir das ligações cadastradas */}
        {!hasPlan && (
          <g className="pointer-events-none">
            {edgesOnFloor.map((edge) => {
              const a = buildingMap.nodes.find((n) => n.id === edge.nodeA);
              const b = buildingMap.nodes.find((n) => n.id === edge.nodeB);
              if (!a || !b) return null;
              return <line key={edge.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ffffff" strokeWidth={Math.max(24, 16 * k)} strokeLinecap="round" />;
            })}
          </g>
        )}

        {/* Ligações do grafo: só no editor */}
        {!isNav && (
          <g className="pointer-events-none">
            {edgesOnFloor.map((edge) => {
              const a = buildingMap.nodes.find((n) => n.id === edge.nodeA);
              const b = buildingMap.nodes.find((n) => n.id === edge.nodeB);
              if (!a || !b) return null;
              return (
                <line
                  key={edge.id}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={edge.courierOnly ? '#b98300' : INK}
                  strokeWidth={(edge.courierOnly ? 3 : 2) * k}
                  strokeDasharray={edge.courierOnly ? `${7 * k} ${5 * k}` : undefined}
                  opacity={edge.courierOnly ? 0.9 : 0.4}
                />
              );
            })}
          </g>
        )}

        {/* Lojas */}
        <g>
          {unitsOnFloor.map((unit) => {
            const isSelected = selectedUnitId === unit.id;
            const isHovered = hoveredUnit?.id === unit.id;
            const n = unit.polygon.length || 1;
            const cx = unit.polygon.reduce((acc, p) => acc + p.x, 0) / n;
            const cy = unit.polygon.reduce((acc, p) => acc + p.y, 0) / n;
            const label = (showStoreLabels || isHovered) && !(isNav && isSelected);
            return (
              <g
                key={unit.id}
                className={isNav ? undefined : 'cursor-pointer'}
                onClick={(e) => {
                  if (dragDistanceMovedRef.current <= 6) {
                    e.stopPropagation();
                    onSelectUnit?.(unit);
                  }
                }}
                onMouseEnter={() => !isNav && setHoveredUnit(unit)}
                onMouseLeave={() => setHoveredUnit(null)}
              >
                <polygon
                  points={pts(unit.polygon)}
                  fill={isSelected ? FAIXA : isHovered ? 'rgba(22,24,28,0.10)' : hasPlan ? 'rgba(255,255,255,0.01)' : '#d9d6ce'}
                  fillOpacity={isSelected && hasPlan ? 0.7 : 1}
                  stroke={isSelected ? INK : hasPlan ? (isEditorMode ? 'rgba(22,24,28,0.4)' : 'transparent') : '#ffffff'}
                  strokeWidth={(isSelected ? 2.5 : hasPlan ? 1.25 : 2) * k}
                  strokeLinejoin="round"
                  strokeDasharray={hasPlan && isEditorMode && !isSelected ? `${4 * k} ${3 * k}` : undefined}
                />
                {label && (
                  <text
                    x={cx}
                    y={cy + 4 * k}
                    textAnchor="middle"
                    fill={INK}
                    fontSize={11.5 * k}
                    fontWeight={600}
                    stroke="#ffffff"
                    strokeWidth={3 * k}
                    paintOrder="stroke"
                    className="pointer-events-none select-none"
                  >
                    {unit.name}
                  </text>
                )}
                {isEditorMode && unit.door && <circle cx={unit.door.x} cy={unit.door.y} r={3.5 * k} fill="#ffffff" stroke={INK} strokeWidth={1.5 * k} />}
              </g>
            );
          })}
        </g>

        {/* Contorno em construção (editor) */}
        {isEditorMode && draftPoints.length > 0 && (
          <g>
            {draftPoints.length > 1 && <polyline points={pts(draftPoints)} fill="rgba(255,194,26,0.25)" stroke={INK} strokeWidth={2 * k} strokeDasharray={`${5 * k} ${4 * k}`} />}
            {draftPoints.map((p, idx) => (
              <circle key={idx} cx={p.x} cy={p.y} r={4.5 * k} fill={FAIXA} stroke={INK} strokeWidth={1.5 * k} />
            ))}
          </g>
        )}

        {/* Rota: faixa de asfalto com tracejado amarelo, como pintura no chão. Espessura fixa na tela. */}
        {traversedPath && traversedPath.length > 1 && (
          <polyline points={pts(traversedPath)} fill="none" stroke="#848992" strokeOpacity={0.6} strokeWidth={7 * k} strokeLinecap="round" strokeLinejoin="round" />
        )}
        {routeToDraw && (
          <g className="pointer-events-none">
            <polyline points={pts(routeToDraw)} fill="none" stroke="#ffffff" strokeWidth={15 * k} strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={pts(routeToDraw)} fill="none" stroke={INK} strokeWidth={10 * k} strokeLinecap="round" strokeLinejoin="round" />
            <polyline
              points={pts(routeToDraw)}
              fill="none"
              stroke={FAIXA}
              strokeWidth={2.75 * k}
              strokeLinejoin="round"
              strokeDasharray={`${11 * k} ${11 * k}`}
              style={{ strokeDashoffset: 0, animation: `faixa-corre-k 1.1s linear infinite`, ['--dash' as string]: `${-22 * k}px` }}
            />
          </g>
        )}

        {/* Pontos do grafo (editor) */}
        {isEditorMode && (
          <g>
            {nodesOnFloor.map((node) => {
              const isSelected = node.id === selectedNodeId;
              const isEntry = node.type === 'entrance' || node.type === 'courier_parking' || node.type === 'qr_anchor';
              const isVertical = node.type === 'vertical_connector' || !!node.connectorId;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y}) scale(${k})`}
                  className="cursor-pointer"
                  onClick={(e) => {
                    if (dragDistanceMovedRef.current <= 6) {
                      e.stopPropagation();
                      onCanvasNodeClick?.(node.id);
                    }
                  }}
                >
                  <circle r={14} fill="transparent" />
                  {isVertical ? (
                    <rect x={-6} y={-6} width={12} height={12} rx={2} fill={isSelected ? FAIXA : '#ffffff'} stroke={INK} strokeWidth={2} />
                  ) : (
                    <circle r={isSelected ? 7.5 : isEntry ? 6.5 : 5} fill={isSelected ? FAIXA : isEntry ? INK : '#ffffff'} stroke={INK} strokeWidth={isSelected ? 2.5 : 1.75} />
                  )}
                  {node.label && (
                    <text y={-11} textAnchor="middle" fill={INK} fontSize={10} fontWeight={600} stroke="#ffffff" strokeWidth={3} paintOrder="stroke" className="pointer-events-none">
                      {node.label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        )}

        {/* Conectores entre pisos (fora do editor, onde já aparecem como pontos) */}
        {!isEditorMode &&
          connectorMarks.map((c) => {
            const w = Math.min(230, c.name.length * 7 + 22);
            return (
              <g key={`vc-${c.node.id}`} transform={`translate(${c.node.x}, ${c.node.y}) scale(${k})`} className="pointer-events-none">
                <rect x={-14} y={-14} width={28} height={28} rx={7} fill={c.onRoute ? FAIXA : '#ffffff'} stroke={INK} strokeWidth={c.onRoute ? 2.5 : 1.75} />
                <ConnectorGlyph type={c.type} />
                {c.onRoute && c.name && !minimal && (
                  <g transform="translate(0, -20)">
                    <rect x={-w / 2} y={-22} width={w} height={22} rx={6} fill="#ffffff" stroke={INK} strokeWidth={1.5} />
                    <text x={0} y={-6.5} textAnchor="middle" fill={INK} fontSize={12} fontWeight={600}>
                      {c.name.length > 30 ? `${c.name.slice(0, 29)}…` : c.name}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

        {/* Partida */}
        {isNav && startNode && (
          <g transform={`translate(${startNode.x}, ${startNode.y}) scale(${k})`} className="pointer-events-none">
            <circle r={7} fill="#ffffff" stroke={INK} strokeWidth={3} />
          </g>
        )}

        {/* Destino: pino + etiqueta com o nome, sempre legível */}
        {isNav && targetNode && (
          <g transform={`translate(${targetNode.x}, ${targetNode.y}) scale(${k})`} className="pointer-events-none">
            <circle r={13} fill={INK} stroke="#ffffff" strokeWidth={3} />
            <circle r={5} fill={FAIXA} />
            {targetLabel && !minimal && (
              <g transform="translate(0, -24)">
                <rect x={-labelW / 2} y={-22} width={labelW} height={22} rx={6} fill={INK} />
                <text x={0} y={-6.5} textAnchor="middle" fill="#ffffff" fontSize={12.5} fontWeight={600}>
                  {targetLabel.length > 28 ? `${targetLabel.slice(0, 27)}…` : targetLabel}
                </text>
                <path d="M -5 -1 L 0 5 L 5 -1 Z" fill={INK} />
              </g>
            )}
          </g>
        )}

        {/* Você está aqui */}
        {userPosition && (
          <g transform={`translate(${userPosition.x}, ${userPosition.y}) scale(${k})`} className="pointer-events-none">
            <circle r={17} fill={FAIXA} opacity={0.45} className="pulso" />
            <circle r={15} fill={FAIXA} stroke={INK} strokeWidth={3} />
            <g transform={`rotate(${userHeading || 0})`}>
              <polygon points="0,-9 6.5,6 0,2.5 -6.5,6" fill={INK} />
            </g>
          </g>
        )}
      </svg>

      {/* Loja sob o cursor (fora da navegação) */}
      {hoveredUnit && !isNav && !isEditorMode && !isDragging && (
        <div className="hud-control absolute bottom-3 right-3 z-20 max-w-xs rounded-[10px] bg-papel px-3 py-2 shadow-[0_0_0_1px_var(--color-linha-forte)]">
          <p className="text-[13px] font-semibold">
            {hoveredUnit.name}
            {hoveredUnit.code && <span className="ml-2 font-normal text-concreto">{hoveredUnit.code}</span>}
          </p>
          {hoveredUnit.courierPickup?.windowName && <p className="text-[12px] text-grafite">{hoveredUnit.courierPickup.windowName}</p>}
        </div>
      )}
    </div>
  );
};
