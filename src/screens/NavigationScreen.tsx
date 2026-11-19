import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Crosshair, Footprints, Image as ImageIcon, ImageOff, List, Pause, Play, ScanLine, Volume2, VolumeX, X } from 'lucide-react';
import { useLightMode } from '../utils/lightMode';
import type { BuildingMap, RouteInstruction, UserProfile } from '../types/map';
import { calculateIndoorRoute } from '../utils/pathfinding';
import { InteractiveMapCanvas } from '../components/InteractiveMapCanvas';
import { useIndoorNavigation } from '../utils/useIndoorNavigation';
import { audioNav } from '../utils/audioNavigation';
import { haptics } from '../utils/haptics';
import { BarraTopo, Pictograma, walkMinutes, type PictogramaTipo } from '../ui/kit';
import { compassBearing, nextManeuver, pathLength, relativeTurn, roundMeters } from '../utils/maneuvers';
import { advanceAlongRoute, positionUncertaintyM } from '../utils/pdr';
import { motionPermission } from '../utils/sensorPermissions';
import { useCompass } from '../utils/useCompass';
import { ImmersiveView } from '../components/ImmersiveView';
import { QrScanner } from '../components/QrScanner';
import type { Point } from '../types/map';

interface NavigationScreenProps {
  buildingMap: BuildingMap;
  originId: string;
  targetNodeId: string;
  destName: string;
  selectedUnitId: string | null;
  userProfile: UserProfile;
  /** Controles de simulação: só para a equipe em pré-visualização. O entregador nunca os vê. */
  devTools?: boolean;
  onBack: () => void;
  onSteps: () => void;
  onArrived: () => void;
  /** A pessoa leu uma placa fora da rota: recalcular a partir dali. */
  onReroute: (fromNodeId: string) => void;
}

const VERTICAL: ReadonlyArray<RouteInstruction['iconType']> = ['elevator', 'escalator', 'stairs'];

export const NavigationScreen: React.FC<NavigationScreenProps> = ({
  buildingMap,
  originId,
  targetNodeId,
  destName,
  selectedUnitId,
  userProfile,
  devTools = false,
  onBack,
  onSteps,
  onArrived,
  onReroute,
}) => {
  const [isMuted, setIsMuted] = useState<boolean>(audioNav.isMuted());
  const [segIdx, setSegIdx] = useState(0);
  const [immersive, setImmersive] = useState(false);
  const compass = useCompass();
  const [scanning, setScanning] = useState(false);
  const [light, setLight] = useLightMode();
  const hasPlanImage = buildingMap.floors.some((f) => f.backgroundImage);
  const [positionNote, setPositionNote] = useState<string | null>(null);
  // Câmera do mapa: começa mostrando a rota inteira; passa a seguir a pessoa quando ela começa a andar.
  const [overview, setOverview] = useState(true);
  // Piso exibido no mapa: normalmente o piso onde a pessoa está; dá para espiar os outros pisos da rota.
  const [viewFloorId, setViewFloorId] = useState<string | null>(null);
  const [cameraTick, setCameraTick] = useState(0);

  // Memorizada: um objeto novo a cada renderização faria o hook de navegação reiniciar em loop.
  const route = useMemo(
    () => calculateIndoorRoute(buildingMap, originId, targetNodeId, userProfile),
    [buildingMap, originId, targetNodeId, userProfile],
  );

  const segments = route?.floorSegments ?? [];
  const segment = segments[Math.min(segIdx, Math.max(0, segments.length - 1))];
  const activeFloorId = segment?.floorId ?? buildingMap.floors[0]?.id ?? '';
  const isLastSegment = segIdx >= segments.length - 1;

  const onSegmentEnd = useCallback(() => haptics.success(), []);
  // Diferença entre para onde a pessoa anda (bússola) e o corredor da rota; atualizada a cada renderização.
  const headingDiffRef = useRef<number | null>(null);
  const reverseStepsRef = useRef(0);
  const [wrongWay, setWrongWay] = useState(false);
  const stepFilter = useCallback((stepM: number) => {
    const advance = advanceAlongRoute(stepM, headingDiffRef.current);
    if (advance === 0 && headingDiffRef.current !== null) {
      reverseStepsRef.current += 1;
      if (reverseStepsRef.current >= 4) setWrongWay(true);
    } else {
      reverseStepsRef.current = 0;
      setWrongWay(false);
    }
    return advance;
  }, []);
  const navOptions = useMemo(() => ({ stepFilter }), [stepFilter]);
  const nav = useIndoorNavigation(route, activeFloorId, onSegmentEnd, navOptions);

  // "Play": ao abrir a rota já começa a contar passos e a ler a bússola (permissões pedidas no toque anterior).
  useEffect(() => {
    if (motionPermission() !== 'denied') void nav.requestSensorPermission();
    void compass.start();
    // só ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moving = nav.sensorActive || nav.isSimulating;
  useEffect(() => {
    if (moving) {
      setOverview(false);
      nav.recenter();
    }
    // só reage ao início do movimento
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving]);

  // Depois de trocar de piso o mapa mostra o trecho novo inteiro; volta a seguir assim que a pessoa avança.
  const resumeFollowRef = useRef(false);
  useEffect(() => {
    if (resumeFollowRef.current && moving && nav.progressPercent >= 4) {
      resumeFollowRef.current = false;
      setOverview(false);
      nav.recenter();
      setCameraTick((t) => t + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.progressPercent, moving]);

  const followMe = () => {
    setOverview(false);
    nav.recenter();
    setCameraTick((t) => t + 1);
  };

  const floorOf = (id: string) => buildingMap.floors.find((f) => f.id === id);
  const nextFloor = !isLastSegment ? floorOf(segments[segIdx + 1].floorId) : undefined;

  // Placa de manobra. Curvas vêm da geometria da rota (posição atual → vértices que faltam);
  // troca de piso e chegada vêm das instruções do trajeto.
  const floorInstructions = (route?.instructions ?? []).filter((i) => i.floorId === activeFloorId);
  const vertical = floorInstructions.find((i) => VERTICAL.includes(i.iconType));
  const segmentDone = nav.hasArrived;
  const arrived = segmentDone && isLastSegment;

  const segPoints = segment?.points ?? [];
  const segPx = pathLength(segPoints);
  const metersPerPx = segPx > 0 && segment ? segment.distanceMeters / segPx : 0;
  const ahead = nav.remainingPath.length > 1 ? nav.remainingPath : segPoints;
  const maneuver = nextManeuver(ahead);
  const segRemaining = Math.max(0, Math.round((segment?.distanceMeters ?? 0) * (1 - nav.progressPercent / 100)));

  const tracking = nav.sensorActive && nav.motionAlive;
  const segRemainingRaw = () => segRemaining;
  const uncertaintyFor = () => positionUncertaintyM(nav.metersSinceAnchor);
  let sign: { tipo: PictogramaTipo; titulo: string; detalhe: string };
  let spoken: { key: string; text: string };
  const nearEnd = isLastSegment && !arrived && (tracking || nav.isSimulating) && segRemainingRaw() <= uncertaintyFor();
  if (arrived) {
    sign = { tipo: 'destination', titulo: 'Você chegou', detalhe: destName };
    spoken = { key: 'arrived', text: `Você chegou. ${destName}.` };
  } else if (nearEnd) {
    sign = { tipo: 'destination', titulo: 'Você está chegando', detalhe: `${destName} deve estar a menos de ${uncertaintyFor()} m` };
    spoken = { key: 'chegando', text: `Você está chegando. Procure ${destName}.` };
  } else if (segmentDone && vertical) {
    sign = { tipo: vertical.iconType, titulo: vertical.title, detalhe: vertical.description };
    spoken = { key: `vertical:${segIdx}`, text: `${vertical.title}. ${vertical.description}` };
  } else if (maneuver) {
    const meters = roundMeters(maneuver.distancePx * metersPerPx);
    const at = buildingMap.nodes.find((n) => n.floorId === activeFloorId && n.x === maneuver.vertex.x && n.y === maneuver.vertex.y)?.label;
    const verb = maneuver.turn === 'right' ? 'Vire à direita' : maneuver.turn === 'left' ? 'Vire à esquerda' : 'Faça o retorno';
    const near = meters <= 8;
    sign = { tipo: maneuver.turn, titulo: verb, detalhe: near ? (at ? `agora · ${at}` : 'agora') : `em ${meters} m${at ? ` · ${at}` : ''}` };
    spoken = {
      key: `${segIdx}:${maneuver.vertex.x},${maneuver.vertex.y}:${near ? 'perto' : 'longe'}`,
      text: near ? `${verb}.` : `Em ${meters} metros, ${verb.toLowerCase()}.`,
    };
  } else if (!isLastSegment && vertical?.connector && nextFloor) {
    const c = vertical.connector;
    const near = segRemaining <= 12;
    const tipo = c.type === 'stairs' ? 'stairs' : c.type === 'escalator' ? 'escalator' : 'elevator';
    sign = {
      tipo: near ? tipo : 'straight',
      titulo: near ? `${c.name} à frente` : `Siga até ${c.name}`,
      detalhe: `${segRemaining} m · depois ${c.up ? 'suba' : 'desça'} para ${nextFloor.shortName || nextFloor.name}`,
    };
    spoken = { key: `${segIdx}:conector:${near ? 'perto' : 'longe'}`, text: `Siga até ${c.name}. Depois, ${c.up ? 'suba' : 'desça'} para ${nextFloor.name}.` };
  } else {
    sign = { tipo: 'straight', titulo: 'Siga em frente', detalhe: `${segRemaining} m até ${destName}` };
    spoken = { key: `${segIdx}:reto`, text: `Siga em frente até ${destName}.` };
  }

  const laterMeters = segments.slice(segIdx + 1).reduce((acc, s) => acc + s.distanceMeters, 0);
  const remaining = Math.max(0, Math.round((segment?.distanceMeters ?? 0) * (1 - nav.progressPercent / 100)) + laterMeters);
  const total = route?.totalDistanceMeters ?? 0;
  const overall = total > 0 ? Math.min(100, Math.round(((total - remaining) / total) * 100)) : 0;
  const minutes = arrived ? 0 : walkMinutes(remaining);
  const eta = new Date(Date.now() + minutes * 60_000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  // Voz e vibração a cada nova instrução
  useEffect(() => {
    if (!route) return; // sem rota não há o que falar: nunca narrar uma instrução inventada
    if (arrived) {
      audioNav.playChime('arrival');
      audioNav.speak(spoken.text, true);
    } else {
      haptics.turn();
      audioNav.playChime('turn');
      audioNav.speak(spoken.text);
    }
    // fala só quando a manobra muda (a distância na placa muda a cada passo e não deve ser relida)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, spoken.key]);

  // Bússola: com o norte da planta medido, o marcador e a seta imersiva apontam para onde o celular aponta.
  const floorNorth = floorOf(activeFloorId)?.northDeg;
  const compassLive = compass.status === 'ok' && compass.heading !== null;
  const puckHeading = compassLive && floorNorth !== undefined ? ((compass.heading as number) - floorNorth + 360) % 360 : nav.heading;
  const here = nav.remainingPath[0];
  const nextVertex = nav.remainingPath[1];
  const walkBearing = !segmentDone && floorNorth !== undefined && here && nextVertex ? compassBearing(floorNorth, here, nextVertex) : null;
  useEffect(() => {
    headingDiffRef.current = walkBearing !== null && compassLive ? relativeTurn(walkBearing, compass.heading as number) : null;
  });

  // Margem de erro e "chegando": sem hardware no shopping, a posição é estimada e o app diz isso.
  const uncertainty = positionUncertaintyM(nav.metersSinceAnchor);
  const [now, setNow] = useState(() => Date.now());
  const [openedAt] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 2000);
    return () => window.clearInterval(t);
  }, []);
  const idle = nav.lastStepAt !== null && now - nav.lastStepAt > 6000;

  // Placa lida no caminho: corrige a posição na rota, troca de piso se for o caso, ou recalcula a rota.
  const onPlate = (nodeId: string, name: string) => {
    setScanning(false);
    const node = buildingMap.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const dist = (pts: Point[]) => {
      let best = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((node.x - a.x) * (b.x - a.x) + (node.y - a.y) * (b.y - a.y)) / len2)) : 0;
        best = Math.min(best, Math.hypot(a.x + (b.x - a.x) * t - node.x, a.y + (b.y - a.y) * t - node.y));
      }
      return best;
    };
    const onSeg = segments.findIndex((sg, i) => i >= segIdx && sg.floorId === node.floorId && dist(sg.points) <= 20);
    if (onSeg === -1) {
      audioNav.speak(`Você está em ${name}. Recalculando a rota.`);
      onReroute(nodeId);
      return;
    }
    if (onSeg !== segIdx) {
      setSegIdx(onSeg);
      setViewFloorId(null);
      setPositionNote(`Posição confirmada em ${name}`);
      window.setTimeout(() => nav.jumpToPoint({ x: node.x, y: node.y }), 0);
    } else {
      nav.jumpToPoint({ x: node.x, y: node.y });
      setPositionNote(`Posição confirmada em ${name}`);
    }
    setOverview(false);
    setCameraTick((t) => t + 1);
    audioNav.speak(`Posição confirmada. ${name}.`);
  };

  useEffect(() => {
    if (!positionNote) return;
    const t = window.setTimeout(() => setPositionNote(null), 3500);
    return () => window.clearTimeout(t);
  }, [positionNote]);

  const openImmersive = async () => {
    haptics.light();
    await compass.start(); // no iPhone a permissão da bússola só pode ser pedida a partir de um toque
    setImmersive(true);
  };

  if (!route || !segment) {
    return (
      <div className="flex h-full flex-col bg-papel">
        <BarraTopo titulo={buildingMap.name} onVoltar={onBack} />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="titulo text-[26px]">Sem rota até aqui</p>
          <p className="text-[15px] text-grafite">
            Não há caminho da sua posição até {destName}. Escolha outra entrada ou fale com a equipe do shopping.
          </p>
          <button type="button" onClick={onBack} className="btn btn-asfalto mt-2">
            Voltar
          </button>
        </div>
      </div>
    );
  }

  let primary: React.ReactNode;
  if (arrived || nearEnd) {
    primary = (
      <button type="button" className="btn btn-sinal btn-lg flex-1" onClick={onArrived}>
        <Check size={20} strokeWidth={2.5} /> Cheguei
      </button>
    );
  } else if (segmentDone && nextFloor) {
    primary = (
      <button
        type="button"
        className="btn btn-sinal btn-lg flex-1"
        onClick={() => {
          setSegIdx((i) => i + 1);
          setViewFloorId(null);
          setOverview(true);
          setCameraTick((t) => t + 1);
          resumeFollowRef.current = true;
        }}
      >
        Estou em {nextFloor.shortName || nextFloor.name}
      </button>
    );
  } else if (!nav.sensorActive && motionPermission() !== 'denied') {
    primary = (
      <button
        type="button"
        className="btn btn-asfalto btn-lg flex-1"
        onClick={() => {
          haptics.light();
          nav.requestSensorPermission();
          void compass.start();
        }}
      >
        <Footprints size={20} /> Acompanhar meus passos
      </button>
    );
  } else if (tracking || nav.isSimulating) {
    primary = (
      <button type="button" className="btn btn-contorno btn-lg flex-1" onClick={onArrived}>
        <Check size={20} /> Cheguei
      </button>
    );
  } else {
    // Aparelho sem sensor de passos (ou negado): a posição só anda lendo as placas do caminho.
    primary = (
      <button type="button" className="btn btn-asfalto btn-lg flex-1" onClick={() => setScanning(true)}>
        <ScanLine size={20} /> Ler placa para atualizar
      </button>
    );
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-piso">
      {/* A placa: próxima manobra */}
      <div className="placa absolute inset-x-3 top-[calc(env(safe-area-inset-top)+12px)] z-30 flex items-center gap-3 p-3" role="status" aria-live="polite">
        <Pictograma tipo={sign.tipo} />
        <div className="min-w-0 flex-1">
          <p className="titulo truncate text-[21px]">{sign.titulo}</p>
          <p className="truncate text-[14px] text-white/70">{sign.detalhe}</p>
        </div>
        <button
          type="button"
          className="btn-icone"
          onClick={() => setIsMuted(audioNav.toggleMute())}
          aria-label={isMuted ? 'Ativar voz' : 'Silenciar voz'}
          aria-pressed={!isMuted}
        >
          {isMuted ? <VolumeX size={20} className="text-white/50" /> : <Volume2 size={20} />}
        </button>
      </div>

      {scanning && (
        <QrScanner
          buildingMap={buildingMap}
          titulo="Confirmar posição"
          onAccept={onPlate}
          onClose={(motivo) => {
            setScanning(false);
            if (motivo) setPositionNote(motivo);
          }}
        />
      )}

      {immersive && (
        <ImmersiveView
          bearing={walkBearing}
          heading={compass.heading}
          compassStatus={compass.status}
          sign={sign}
          remainingMeters={remaining}
          arrived={arrived}
          onClose={() => setImmersive(false)}
          miniMap={
            <InteractiveMapCanvas
              variant="nav"
              className="!min-h-0"
              buildingMap={buildingMap}
              activeFloorId={activeFloorId}
              routeResult={route}
              selectedUnitId={selectedUnitId}
              startNodeId={originId}
              targetNodeId={targetNodeId}
              overview={false}
              userPosition={nav.currentPosition}
              userHeading={puckHeading}
              autoFollow
              remainingPath={nav.remainingPath}
              traversedPath={nav.traversedPath}
              minimal
            />
          }
        />
      )}

      {/* Mapa */}
      <div className="relative min-h-0 flex-1">
        {(
          <>
            <InteractiveMapCanvas
              variant="nav"
              buildingMap={buildingMap}
              activeFloorId={viewFloorId ?? activeFloorId}
              routeResult={route}
              selectedUnitId={selectedUnitId}
              startNodeId={originId}
              targetNodeId={targetNodeId}
              targetLabel={destName}
              overview={overview}
              cameraTick={cameraTick}
              insetTop={100}
              onRequestOverview={() => {
                setOverview(true);
                setCameraTick((t) => t + 1);
              }}
              userPosition={(viewFloorId ?? activeFloorId) === activeFloorId ? nav.currentPosition : null}
              userHeading={puckHeading}
              autoFollow={nav.autoFollow}
              onUserPan={() => nav.setAutoFollow(false)}
              traversedPath={nav.traversedPath}
              remainingPath={nav.remainingPath}
            />
            {segments.length > 1 && (
              <div className="hud-control absolute left-3 z-20 flex flex-col gap-1" style={{ top: 112 }} role="group" aria-label="Pisos da rota">
                {segments.map((sg, i) => {
                  const f = floorOf(sg.floorId);
                  const shown = (viewFloorId ?? activeFloorId) === sg.floorId;
                  const here = sg.floorId === activeFloorId;
                  return (
                    <button
                      key={sg.floorId + i}
                      type="button"
                      aria-pressed={shown}
                      onClick={() => {
                        setViewFloorId(here ? null : sg.floorId);
                        setOverview(true);
                        setCameraTick((t) => t + 1);
                      }}
                      className={`num flex h-10 min-w-10 items-center justify-center gap-1 rounded-[10px] px-2 text-[14px] font-bold shadow-[0_0_0_1px_var(--color-linha-forte)] ${
                        shown ? 'bg-asfalto text-white' : 'bg-papel text-asfalto'
                      }`}
                      title={here ? 'Piso onde você está' : `Ver ${f?.name ?? ''}`}
                    >
                      {f?.shortName || f?.name}
                      {here && <span className="h-1.5 w-1.5 rounded-full bg-faixa" aria-label="você está aqui" />}
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                haptics.light();
                setScanning(true);
              }}
              className="btn-icone hud-control absolute right-3 z-20 bg-papel shadow-[0_0_0_1px_var(--color-linha-forte)]"
              style={{ top: 112 + 124 + 8 }}
              aria-label="Confirmar posição lendo uma placa"
              title="Confirmar posição lendo uma placa"
            >
              <ScanLine size={20} />
            </button>
            {hasPlanImage && (
              <button
                type="button"
                onClick={() => setLight(!light)}
                aria-pressed={light}
                className="btn-icone hud-control absolute right-3 z-20 bg-papel shadow-[0_0_0_1px_var(--color-linha-forte)]"
                style={{ top: 112 + 124 + 8 + 52 }}
                aria-label={light ? 'Mostrar a planta do shopping' : 'Mapa leve (sem a imagem da planta)'}
                title={light ? 'Mostrar a planta' : 'Mapa leve: economiza internet'}
              >
                {light ? <ImageIcon size={20} /> : <ImageOff size={20} />}
              </button>
            )}
            {wrongWay && !segmentDone && (
              <div role="alert" className="hud-control absolute inset-x-3 z-20 flex items-center gap-3 rounded-[12px] bg-alerta px-4 py-3 text-white shadow-lg" style={{ top: 112 }}>
                <span className="flex-1 text-[14px] font-semibold leading-snug">Você parece estar indo no sentido contrário. Vire-se e siga a seta.</span>
                <button type="button" onClick={() => setWrongWay(false)} className="btn btn-sm btn-escuro-contorno">
                  Ok
                </button>
              </div>
            )}
            {positionNote && (
              <p role="status" className="tela-entra absolute left-1/2 top-[112px] z-20 -translate-x-1/2 rounded-[10px] bg-saida px-3 py-2 text-[13px] font-semibold text-white shadow-lg">
                {positionNote}
              </p>
            )}
            {viewFloorId && viewFloorId !== activeFloorId && (
              <button
                type="button"
                onClick={() => {
                  setViewFloorId(null);
                  setCameraTick((t) => t + 1);
                }}
                className="btn btn-sm btn-sinal absolute bottom-4 left-1/2 z-20 -translate-x-1/2 shadow-lg"
              >
                Vendo {floorOf(viewFloorId)?.shortName || floorOf(viewFloorId)?.name} · voltar para onde estou
              </button>
            )}
            {!viewFloorId && (overview ? nav.progressPercent > 0 || moving : !nav.autoFollow) && (
              <button type="button" onClick={followMe} className="btn btn-sm btn-asfalto absolute bottom-4 left-1/2 z-20 -translate-x-1/2 shadow-lg">
                <Crosshair size={16} /> Centralizar em mim
              </button>
            )}
          </>
        )}
      </div>

      {/* Folha inferior */}
      <div className="relative z-30 shrink-0 rounded-t-[20px] bg-papel px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-3 shadow-[0_-1px_0_var(--color-linha)]">
        <div className="h-1 overflow-hidden rounded-full bg-trilho" role="progressbar" aria-valuenow={overall} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-asfalto transition-[width] duration-300" style={{ width: `${overall}%` }} />
        </div>

        <div className="mt-3 flex items-end justify-between gap-4">
          <div>
            <p className="num text-[48px] font-bold leading-[0.9]">
              {remaining}
              <span className="ml-1 text-[20px] font-semibold text-concreto">m</span>
            </p>
            <p className="mt-1.5 text-[13px] text-concreto">
              {nav.isSimulating
                ? `Simulando · ${nav.stepsDetectedCount} passos`
                : tracking
                  ? idle
                    ? 'Parado · ande para continuar'
                    : `${nav.stepsDetectedCount} passos`
                  : nav.sensorActive && now - openedAt < 4000
                    ? 'Ligando o contador de passos…'
                    : 'Sem contador de passos'}
              <span className="num"> · ± {uncertainty} m</span>
              {segments.length > 1 ? ` · ${floorOf(activeFloorId)?.shortName ?? ''}` : ''}
            </p>
          </div>
          <dl className="flex gap-5 pb-0.5 text-right">
            <div>
              <dt className="rotulo">Tempo</dt>
              <dd className="num text-[22px] font-bold leading-tight">{minutes} min</dd>
            </div>
            <div>
              <dt className="rotulo">Chegada</dt>
              <dd className="num text-[22px] font-bold leading-tight">{eta}</dd>
            </div>
          </dl>
        </div>


        <div className="mt-4 flex items-center gap-2">
          {primary}
          <button type="button" className="btn-icone bg-trilho" onClick={onSteps} aria-label="Ver passo a passo">
            <List size={20} />
          </button>
          <button type="button" className="btn-icone bg-trilho" onClick={() => void openImmersive()} aria-label="Modo imersivo (câmera)" title="Modo imersivo">
            <Camera size={20} />
          </button>
          <button type="button" className="btn-icone bg-trilho" onClick={onBack} aria-label="Encerrar navegação">
            <X size={20} />
          </button>
        </div>

        {devTools && (
          <div className="mt-3 flex items-center gap-2 border-t border-dashed border-linha-forte pt-3">
            <span className="rotulo flex-1">Demonstração</span>
            {[1, 1.5, 2.5].map((speed) => (
              <button
                key={speed}
                type="button"
                onClick={() => nav.setSimulationSpeed(speed)}
                aria-pressed={nav.simulationSpeed === speed}
                className={`h-8 rounded-[8px] px-2.5 text-[12px] font-semibold ${nav.simulationSpeed === speed ? 'bg-asfalto text-white' : 'bg-trilho text-grafite'}`}
              >
                {speed}×
              </button>
            ))}
            <button type="button" className="btn btn-sm btn-contorno" onClick={() => (nav.isSimulating ? nav.pauseSimulation() : nav.startSimulation())}>
              {nav.isSimulating ? <Pause size={14} /> : <Play size={14} />}
              {nav.isSimulating ? 'Pausar' : 'Simular'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
