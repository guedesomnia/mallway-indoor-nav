import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  BuildingMap, 
  StoreUnit, 
  RouteResult, 
  Point
} from '../types/map';
import { Maximize2, Minimize2, Minus, Plus, Scan } from 'lucide-react';

interface InteractiveMapCanvasProps {
  buildingMap: BuildingMap;
  activeFloorId: string;
  routeResult: RouteResult | null;
  selectedUnitId: string | null;
  onSelectUnit?: (unit: StoreUnit | null) => void;
  startNodeId?: string | null;
  targetNodeId?: string | null;
  isEditorMode?: boolean;
  editorTool?: 'select' | 'draw_unit' | 'add_node' | 'add_edge';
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
}

export const InteractiveMapCanvas: React.FC<InteractiveMapCanvasProps> = ({
  buildingMap,
  activeFloorId,
  routeResult,
  selectedUnitId,
  onSelectUnit,
  startNodeId,
  targetNodeId,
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
}) => {
  const isNav = variant === 'nav';
  const currentFloor = buildingMap.floors.find(f => f.id === activeFloorId) || buildingMap.floors[0];
  const unitsOnFloor = buildingMap.units.filter(u => u.floorId === activeFloorId);
  const nodesOnFloor = buildingMap.nodes.filter(n => n.floorId === activeFloorId);
  const edgesOnFloor = buildingMap.edges.filter(e => e.floorId === activeFloorId);

  // Estados de transformação da câmera
  const [scale, setScale] = useState<number>(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [hoveredUnit, setHoveredUnit] = useState<StoreUnit | null>(null);

  // Refs de controle de gestos e ponteiros
  const containerRef = useRef<HTMLDivElement>(null);
  const pointersMapRef = useRef<Map<number, Point>>(new Map());
  const dragStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number }>({ clientX: 0, clientY: 0, panX: 0, panY: 0 });
  const initialPinchDistanceRef = useRef<number | null>(null);
  const initialPinchScaleRef = useRef<number>(1);
  const dragDistanceMovedRef = useRef<number>(0);
  const wasPannedByUserRef = useRef<boolean>(false);

  const currentFloorRouteSegment = routeResult?.floorSegments.find(
    seg => seg.floorId === activeFloorId
  );

  // =========================================================================
  // 1. CÁLCULO DE ENQUADRAMENTO AUTOMÁTICO (AUTO-FIT TO VIEW)
  // =========================================================================
  const fitToView = useCallback((padding = 24) => {
    if (!containerRef.current) return;
    const containerW = containerRef.current.clientWidth || 360;
    const containerH = containerRef.current.clientHeight || 500;

    const floorW = currentFloor.width || 800;
    const floorH = currentFloor.height || 600;

    const scaleX = (containerW - padding * 2) / floorW;
    const scaleY = (containerH - padding * 2) / floorH;
    const bestScale = Math.min(Math.max(Math.min(scaleX, scaleY), 0.25), 1.8);

    setScale(isNav && padding !== 0 ? Math.max(bestScale, 0.85) : bestScale);
    setPan({ x: 0, y: 0 });
    wasPannedByUserRef.current = false;
  }, [currentFloor.width, currentFloor.height, isNav]);

  // Inicializa enquadramento ao trocar de andar ou mapa
  useEffect(() => {
    // Pequeno delay para garantir que o container calculou seu clientWidth/Height
    const t = setTimeout(() => {
      fitToView(28);
    }, 50);
    return () => clearTimeout(t);
  }, [activeFloorId, buildingMap.id, fitToView]);

  // =========================================================================
  // 2. CÂMERA DE ACOMPANHAMENTO WAZE (AUTO-FOLLOW PUCK)
  // =========================================================================
  useEffect(() => {
    if (userPosition && autoFollow && containerRef.current && !isDragging && !wasPannedByUserRef.current) {
      const floorW = currentFloor.width || 800;
      const floorH = currentFloor.height || 600;

      // O SVG fica centralizado no contêiner e escala a partir do centro (pan 0,0 = planta centralizada).
      // Para trazer o usuário ao centro da tela, desloca-se o oposto da distância dele ao centro da planta.
      const targetPanX = -((userPosition.x - floorW / 2) * scale);
      const targetPanY = -((userPosition.y - floorH / 2) * scale);
      
      setPan({ x: Math.round(targetPanX), y: Math.round(targetPanY) });
    }
  }, [userPosition, autoFollow, scale, currentFloor.width, currentFloor.height, isDragging]);

  // Se autoFollow for religado externamente (ex: botão Recentralizar), reseta a trava de pan do usuário
  useEffect(() => {
    if (autoFollow) {
      wasPannedByUserRef.current = false;
    }
  }, [autoFollow]);

  // =========================================================================
  // 3. ZOOM INTELIGENTE (COM OU SEM PONTO FOCAL)
  // =========================================================================
  const applyZoom = useCallback((delta: number, focalPoint?: { clientX: number; clientY: number }) => {
    setScale(prevScale => {
      const newScale = Math.min(Math.max(Number((prevScale + delta).toFixed(2)), 0.25), 3.5);
      if (newScale === prevScale) return prevScale;

      if (focalPoint && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const cursorX = focalPoint.clientX - rect.left - (rect.width / 2);
        const cursorY = focalPoint.clientY - rect.top - (rect.height / 2);

        const factor = newScale / prevScale;
        setPan(prevPan => ({
          x: Math.round(cursorX - (cursorX - prevPan.x) * factor),
          y: Math.round(cursorY - (cursorY - prevPan.y) * factor)
        }));
      }

      return newScale;
    });
  }, []);

  // Zoom pela Roda do Mouse centrado no cursor
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const zoomDelta = e.deltaY < 0 ? 0.15 : -0.15;
    applyZoom(zoomDelta, { clientX: e.clientX, clientY: e.clientY });
  };

  // =========================================================================
  // 4. SISTEMA UNIVERSAL DE ARRASTO E PINCH (POINTER EVENTS)
  // =========================================================================
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Permite interagir normalmente com botões do HUD flutuante
    if ((e.target as HTMLElement).closest('button') || (e.target as HTMLElement).closest('.hud-control')) {
      return;
    }

    // Se estiver no editor e com ferramenta ativa de desenhar/adicionar nós, delega
    if (isEditorMode && (editorTool === 'draw_unit' || editorTool === 'add_node')) {
      return;
    }

    const container = containerRef.current;
    if (container) {
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // fallback se falhar setPointerCapture
      }
    }

    pointersMapRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragDistanceMovedRef.current = 0;

    // Se for o 1º dedo/mouse
    if (pointersMapRef.current.size === 1) {
      dragStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        panX: pan.x,
        panY: pan.y
      };
      setIsDragging(true);
    } 
    // Se for o 2º dedo (início de Pinch-to-zoom)
    else if (pointersMapRef.current.size === 2) {
      const pts = Array.from(pointersMapRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      initialPinchDistanceRef.current = dist;
      initialPinchScaleRef.current = scale;
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersMapRef.current.has(e.pointerId)) return;

    // Atualiza posição do ponteiro
    pointersMapRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Cenário 1: Pinch-to-zoom com 2 dedos
    if (pointersMapRef.current.size === 2 && initialPinchDistanceRef.current !== null) {
      const pts = Array.from(pointersMapRef.current.values());
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = currentDist / initialPinchDistanceRef.current;
      const targetScale = Math.min(Math.max(initialPinchScaleRef.current * ratio, 0.25), 3.5);
      setScale(Number(targetScale.toFixed(2)));
      wasPannedByUserRef.current = true;
      onUserPan?.();
      return;
    }

    // Cenário 2: Pan regular com 1 ponteiro (mouse ou 1 dedo)
    if (pointersMapRef.current.size === 1) {
      const dx = e.clientX - dragStartRef.current.clientX;
      const dy = e.clientY - dragStartRef.current.clientY;
      dragDistanceMovedRef.current += Math.hypot(dx, dy);

      // Limiar para diferenciar clique de arrasto
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3 || dragDistanceMovedRef.current > 4) {
        if (!wasPannedByUserRef.current) {
          wasPannedByUserRef.current = true;
          onUserPan?.();
        }
      }

      setPan({
        x: dragStartRef.current.panX + dx,
        y: dragStartRef.current.panY + dy
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersMapRef.current.delete(e.pointerId);

    const container = containerRef.current;
    if (container) {
      try {
        container.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    if (pointersMapRef.current.size === 0) {
      setIsDragging(false);
      initialPinchDistanceRef.current = null;
    } else if (pointersMapRef.current.size === 1) {
      // Se sobrou 1 dedo após soltar o outro, reseta referência de pan
      const remainingPt = Array.from(pointersMapRef.current.values())[0];
      dragStartRef.current = {
        clientX: remainingPt.x,
        clientY: remainingPt.y,
        panX: pan.x,
        panY: pan.y
      };
      initialPinchDistanceRef.current = null;
    }
  };

  // Clique no canvas (trata criação de nós no Map Studio)
  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    // Se houve arrasto superior a 5px, não trata como clique no mapa
    if (dragDistanceMovedRef.current > 6) {
      return;
    }

    if (isEditorMode && onAddPointToDraft) {
      const svg = e.currentTarget;
      const rect = svg.getBoundingClientRect();
      const clientX = e.clientX - rect.left;
      const clientY = e.clientY - rect.top;
      
      const x = Math.round((clientX / rect.width) * currentFloor.width);
      const y = Math.round((clientY / rect.height) * currentFloor.height);

      if (x >= 0 && x <= currentFloor.width && y >= 0 && y <= currentFloor.height) {
        onAddPointToDraft({ x, y });
      }
    }
  };

  const INK = '#16181c';
  const FAIXA = '#ffc21a';
  const hasPlan = !!currentFloor.backgroundImage;
  const routePoints = (pts: Point[]) => pts.map(p => `${p.x},${p.y}`).join(' ');
  const routeToDraw = remainingPath && remainingPath.length > 1
    ? remainingPath
    : currentFloorRouteSegment && currentFloorRouteSegment.points.length > 1
    ? currentFloorRouteSegment.points
    : null;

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
      style={{
        cursor: isDragging ? 'grabbing' : isEditorMode && editorTool !== 'select' ? 'crosshair' : 'grab',
        touchAction: 'none'
      }}
    >
      {/* Controles de zoom */}
      <div
        className={`hud-control absolute right-3 z-20 flex flex-col overflow-hidden rounded-[10px] bg-papel shadow-[0_0_0_1px_var(--color-linha-forte)] ${
          isNav ? 'top-[calc(env(safe-area-inset-top)+100px)]' : 'top-3'
        }`}
      >
        <button type="button" onClick={() => applyZoom(0.25)} className="flex h-10 w-10 items-center justify-center text-asfalto hover:bg-piso" aria-label="Aproximar">
          <Plus size={18} />
        </button>
        <span className="h-px bg-linha" />
        <button type="button" onClick={() => applyZoom(-0.25)} className="flex h-10 w-10 items-center justify-center text-asfalto hover:bg-piso" aria-label="Afastar">
          <Minus size={18} />
        </button>
        <span className="h-px bg-linha" />
        <button type="button" onClick={() => fitToView(0)} className="flex h-10 w-10 items-center justify-center text-asfalto hover:bg-piso" aria-label="Ver a planta inteira">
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
      </div>

      {/* Piso atual (editor) */}
      {!isNav && (
        <div className="hud-control absolute left-3 top-3 z-20 flex h-8 items-center gap-2 rounded-[8px] bg-papel px-3 text-[13px] font-semibold shadow-[0_0_0_1px_var(--color-linha-forte)]">
          {currentFloor.name}
          <span className="num font-medium text-concreto">{Math.round(scale * 100)}%</span>
        </div>
      )}

      <svg
        id="map-canvas-svg"
        width={currentFloor.width}
        height={currentFloor.height}
        viewBox={`0 0 ${currentFloor.width} ${currentFloor.height}`}
        onClick={handleCanvasClick}
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
          transformOrigin: 'center center',
          transition: isDragging ? 'none' : 'transform 0.16s cubic-bezier(0.23, 1, 0.32, 1)',
          willChange: 'transform'
        }}
        className="pointer-events-auto shrink-0 overflow-visible"
      >
        {/* Piso */}
        <rect width={currentFloor.width} height={currentFloor.height} rx="10" fill="#ffffff" stroke="rgba(22,24,28,0.14)" strokeWidth="1.5" />

        {hasPlan && (
          <image
            href={currentFloor.backgroundImage}
            x="0"
            y="0"
            width={currentFloor.width}
            height={currentFloor.height}
            opacity={currentFloor.backgroundOpacity ?? 0.95}
            preserveAspectRatio="xMidYMid slice"
          />
        )}

        {/* Conexões do grafo: só no editor */}
        {!isNav && (
          <g className="pointer-events-none">
            {edgesOnFloor.map(edge => {
              const nodeA = buildingMap.nodes.find(n => n.id === edge.nodeA);
              const nodeB = buildingMap.nodes.find(n => n.id === edge.nodeB);
              if (!nodeA || !nodeB) return null;
              return (
                <line
                  key={edge.id}
                  x1={nodeA.x}
                  y1={nodeA.y}
                  x2={nodeB.x}
                  y2={nodeB.y}
                  stroke={edge.courierOnly ? '#b98300' : INK}
                  strokeWidth={edge.courierOnly ? 3 : 2}
                  strokeDasharray={edge.courierOnly ? '7 5' : undefined}
                  opacity={edge.courierOnly ? 0.9 : 0.35}
                />
              );
            })}
          </g>
        )}

        {/* Lojas */}
        <g>
          {unitsOnFloor.map(unit => {
            const isSelected = selectedUnitId === unit.id;
            const isHovered = hoveredUnit?.id === unit.id;
            const avgX = unit.polygon.reduce((acc, pt) => acc + pt.x, 0) / (unit.polygon.length || 1);
            const avgY = unit.polygon.reduce((acc, pt) => acc + pt.y, 0) / (unit.polygon.length || 1);
            const showLabel = !hasPlan || isSelected || isHovered || isEditorMode;

            return (
              <g
                key={unit.id}
                className="cursor-pointer"
                onClick={(e) => {
                  if (dragDistanceMovedRef.current <= 6) {
                    e.stopPropagation();
                    onSelectUnit?.(unit);
                  }
                }}
                onMouseEnter={() => setHoveredUnit(unit)}
                onMouseLeave={() => setHoveredUnit(null)}
              >
                <polygon
                  points={unit.polygon.map(pt => `${pt.x},${pt.y}`).join(' ')}
                  fill={isSelected ? FAIXA : isHovered ? 'rgba(22,24,28,0.10)' : hasPlan ? 'rgba(255,255,255,0.01)' : '#f4f3ef'}
                  fillOpacity={isSelected && hasPlan ? 0.55 : 1}
                  stroke={isSelected ? INK : hasPlan ? (isEditorMode ? 'rgba(22,24,28,0.35)' : 'transparent') : 'rgba(22,24,28,0.22)'}
                  strokeWidth={isSelected ? 2.5 : 1.25}
                  strokeLinejoin="round"
                  strokeDasharray={hasPlan && isEditorMode && !isSelected ? '4 3' : undefined}
                />

                {showLabel && (
                  <g className="pointer-events-none select-none">
                    <text
                      x={avgX}
                      y={avgY + 4}
                      textAnchor="middle"
                      fill={INK}
                      fontSize="12"
                      fontWeight="600"
                      stroke="#ffffff"
                      strokeWidth={hasPlan ? 3 : 0}
                      paintOrder="stroke"
                    >
                      {unit.name}
                    </text>
                    {unit.code && !hasPlan && (
                      <text x={avgX} y={avgY + 18} textAnchor="middle" fill="#848992" fontSize="10" fontWeight="500">
                        {unit.code}
                      </text>
                    )}
                  </g>
                )}

                {isEditorMode && unit.door && (
                  <circle cx={unit.door.x} cy={unit.door.y} r="4" fill="#ffffff" stroke={INK} strokeWidth="1.5" />
                )}
              </g>
            );
          })}
        </g>

        {/* Contorno em construção (editor) */}
        {isEditorMode && draftPoints.length > 0 && (
          <g>
            {draftPoints.length > 1 && (
              <polyline points={routePoints(draftPoints)} fill="rgba(255,194,26,0.25)" stroke={INK} strokeWidth="2" strokeDasharray="5 4" />
            )}
            {draftPoints.map((pt, idx) => (
              <circle key={idx} cx={pt.x} cy={pt.y} r="4.5" fill={FAIXA} stroke={INK} strokeWidth="1.5" />
            ))}
          </g>
        )}

        {/* Rota: faixa de asfalto com tracejado amarelo, como pintura no chão */}
        {traversedPath && traversedPath.length > 1 && (
          <polyline points={routePoints(traversedPath)} fill="none" stroke="#848992" strokeOpacity="0.55" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {routeToDraw && (
          <g className="pointer-events-none">
            <polyline points={routePoints(routeToDraw)} fill="none" stroke="#ffffff" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={routePoints(routeToDraw)} fill="none" stroke={INK} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
            <polyline
              points={routePoints(routeToDraw)}
              fill="none"
              stroke={FAIXA}
              strokeWidth="3"
              strokeLinecap="butt"
              strokeLinejoin="round"
              strokeDasharray="14 14"
              className="rota-faixa"
            />
          </g>
        )}

        {/* Pontos: partida e destino sempre; os demais só no editor */}
        <g>
          {nodesOnFloor.map(node => {
            const isStart = node.id === startNodeId;
            const isTarget = node.id === targetNodeId;
            const isSelected = node.id === selectedNodeId;
            if (!isEditorMode && !isStart && !isTarget) return null;
            const isEntry = node.type === 'entrance' || node.type === 'courier_parking' || node.type === 'qr_anchor';

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                className={isEditorMode ? 'cursor-pointer' : 'pointer-events-none'}
                onClick={(e) => {
                  if (dragDistanceMovedRef.current <= 6) {
                    e.stopPropagation();
                    onCanvasNodeClick?.(node.id);
                  }
                }}
              >
                {isTarget ? (
                  <>
                    <circle r="13" fill={INK} stroke="#ffffff" strokeWidth="3" />
                    <circle r="5" fill={FAIXA} />
                  </>
                ) : isStart ? (
                  <circle r="7" fill="#ffffff" stroke={INK} strokeWidth="3" />
                ) : (
                  <circle
                    r={isSelected ? 7.5 : node.connectorId || node.type === 'vertical_connector' ? 6.5 : isEntry ? 6.5 : 5}
                    fill={isSelected ? FAIXA : isEntry ? INK : '#ffffff'}
                    stroke={INK}
                    strokeWidth={isSelected ? 2.5 : 1.75}
                  />
                )}

                {isEditorMode && node.label && !isStart && !isTarget && (
                  <text y={-10} textAnchor="middle" fill={INK} fontSize="9.5" fontWeight="600" stroke="#ffffff" strokeWidth="3" paintOrder="stroke" className="pointer-events-none">
                    {node.label}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Você está aqui */}
        {userPosition && (
          <g transform={`translate(${userPosition.x}, ${userPosition.y})`} className="pointer-events-none">
            <circle r="16" fill={FAIXA} opacity="0.5" className="pulso" />
            <circle r="15" fill={FAIXA} stroke={INK} strokeWidth="3" />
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
