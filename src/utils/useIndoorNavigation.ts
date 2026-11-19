import { useState, useEffect, useRef, useCallback } from 'react';
import { RouteResult, Point } from '../types/map';
import { StepDetector } from './pdr';
import { motionPermission } from './sensorPermissions';

export interface IndoorNavState {
  currentPosition: Point | null;
  heading: number; // Ângulo em graus
  currentStepIndex: number;
  remainingDistanceMeters: number;
  remainingTimeMinutes: number;
  progressPercent: number;
  isMoving: boolean;
  speedKmh: number;
  isSimulating: boolean;
  sensorActive: boolean;
  stepsDetectedCount: number;
  traversedPath: Point[];
  remainingPath: Point[];
  autoFollow: boolean;
  simulationSpeed: number;
  hasArrived: boolean;
}

export interface NavOptions {
  /** Recebe o tamanho do passo detectado e devolve quanto avançar na rota (ex.: zero se a pessoa anda de costas). */
  stepFilter?: (stepM: number) => number;
}

const SIM_CADENCE = 1.8; // passos por segundo de uma caminhada normal
const SIM_STEP_M = 0.71;

export function useIndoorNavigation(
  routeResult: RouteResult | null,
  activeFloorId: string,
  onArrival?: () => void,
  options: NavOptions = {}
) {
  const stepFilterRef = useRef(options.stepFilter);
  useEffect(() => {
    stepFilterRef.current = options.stepFilter;
  }, [options.stepFilter]);
  // O aparelho está mandando dados de movimento? (computador e alguns navegadores não mandam nada)
  const [motionAlive, setMotionAlive] = useState(false);
  // Metros andados desde a última confirmação de posição (início, placa lida, troca de piso): base da margem de erro.
  const [metersSinceAnchor, setMetersSinceAnchor] = useState(0);
  const [lastStepAt, setLastStepAt] = useState<number | null>(null);
  // Coleta todos os pontos do piso ativo
  const floorSegment = routeResult?.floorSegments.find(s => s.floorId === activeFloorId);
  const rawPoints = floorSegment?.points || [];

  const [currentPosition, setCurrentPosition] = useState<Point | null>(null);
  const [heading, setHeading] = useState<number>(0);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [remainingDistance, setRemainingDistance] = useState<number>(0);
  const [remainingTime, setRemainingTime] = useState<number>(0);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [isMoving, setIsMoving] = useState<boolean>(false);
  const [speedKmh, setSpeedKmh] = useState<number>(0);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [simulationSpeed, setSimulationSpeed] = useState<number>(1.5); // 1.5x velocidade
  const [sensorActive, setSensorActive] = useState<boolean>(false);
  const [stepsDetectedCount, setStepsDetectedCount] = useState<number>(0);
  const [traversedPath, setTraversedPath] = useState<Point[]>([]);
  const [remainingPath, setRemainingPath] = useState<Point[]>([]);
  const [autoFollow, setAutoFollow] = useState<boolean>(true);
  const [hasArrived, setHasArrived] = useState<boolean>(false);

  // Distância acumulada percorrida em pixels no SVG
  const distanceTraveledPxRef = useRef<number>(0);
  const totalLengthPxRef = useRef<number>(0);

  // Calcula comprimentos de segmentos
  const segmentLengthsRef = useRef<number[]>([]);
  const cumulativeLengthsRef = useRef<number[]>([]);

  // Inicializa quando a rota muda
  useEffect(() => {
    if (rawPoints.length < 2) {
      setCurrentPosition(null);
      setTraversedPath([]);
      setRemainingPath([]);
      setRemainingDistance(0);
      setProgressPercent(0);
      setHasArrived(false);
      return;
    }

    let totalPx = 0;
    const segs: number[] = [];
    const cum: number[] = [0];

    for (let i = 0; i < rawPoints.length - 1; i++) {
      const p1 = rawPoints[i];
      const p2 = rawPoints[i + 1];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      segs.push(dist);
      totalPx += dist;
      cum.push(totalPx);
    }

    segmentLengthsRef.current = segs;
    cumulativeLengthsRef.current = cum;
    totalLengthPxRef.current = totalPx;
    distanceTraveledPxRef.current = 0;

    setCurrentPosition(rawPoints[0]);
    setTraversedPath([rawPoints[0]]);
    setRemainingPath(rawPoints);

    // Ângulo inicial
    if (rawPoints.length >= 2) {
      const dx = rawPoints[1].x - rawPoints[0].x;
      const dy = rawPoints[1].y - rawPoints[0].y;
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      setHeading(angle);
    }

    const totalMeters = floorSegment?.distanceMeters || routeResult?.totalDistanceMeters || 100;
    setRemainingDistance(totalMeters);
    setRemainingTime(routeResult?.estimatedMinutes || 2);
    setProgressPercent(0);
    setCurrentStepIndex(0);
    setHasArrived(false);
    setIsMoving(false);
    setMetersSinceAnchor(0);
  }, [routeResult, activeFloorId]);

  // Função para interpolar posição baseada na distância percorrida
  const updatePositionAtDistance = useCallback((distPx: number) => {
    if (rawPoints.length < 2 || totalLengthPxRef.current === 0) return;

    const clampedDist = Math.max(0, Math.min(distPx, totalLengthPxRef.current));
    const cum = cumulativeLengthsRef.current;
    
    // Acha o segmento atual
    let segIdx = 0;
    while (segIdx < cum.length - 1 && cum[segIdx + 1] < clampedDist) {
      segIdx++;
    }

    // Chegar exatamente ao fim do trecho também conta como chegada (antes, a distância era limitada ao total e
    // o índice nunca passava do último segmento: o app jamais reconhecia que a pessoa tinha chegado).
    if (segIdx >= rawPoints.length - 1 || clampedDist >= totalLengthPxRef.current - 0.01) {
      // Chegou ao fim da rota
      const lastPoint = rawPoints[rawPoints.length - 1];
      setCurrentPosition(lastPoint);
      setTraversedPath(rawPoints);
      setRemainingPath([lastPoint]);
      setProgressPercent(100);
      setRemainingDistance(0);
      setRemainingTime(0);
      setIsMoving(false);
      setIsSimulating(false);
      setHasArrived(true);
      if (onArrival) onArrival();
      return;
    }

    const pStart = rawPoints[segIdx];
    const pEnd = rawPoints[segIdx + 1];
    const segLength = segmentLengthsRef.current[segIdx];
    const distInSeg = clampedDist - cum[segIdx];
    const t = segLength > 0 ? distInSeg / segLength : 0;

    const currX = Math.round(pStart.x + (pEnd.x - pStart.x) * t);
    const currY = Math.round(pStart.y + (pEnd.y - pStart.y) * t);
    const pos: Point = { x: currX, y: currY };

    // Calcula direção (heading)
    const dx = pEnd.x - pStart.x;
    const dy = pEnd.y - pStart.y;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;

    setCurrentPosition(pos);
    setHeading(angle);

    // Caminho percorrido e restante
    const traversed = [...rawPoints.slice(0, segIdx + 1), pos];
    const remaining = [pos, ...rawPoints.slice(segIdx + 1)];
    setTraversedPath(traversed);
    setRemainingPath(remaining);

    // Atualiza progresso e métricas
    const progress = (clampedDist / totalLengthPxRef.current);
    setProgressPercent(Math.round(progress * 100));

    const totalMeters = floorSegment?.distanceMeters || routeResult?.totalDistanceMeters || 120;
    const remMeters = Math.max(0, Math.round(totalMeters * (1 - progress)));
    setRemainingDistance(remMeters);
    setRemainingTime(Math.max(1, Math.ceil(remMeters / 60)));

    // Atualiza etapa das instruções
    if (routeResult && routeResult.instructions.length > 0) {
      const stepIdx = Math.min(
        routeResult.instructions.length - 1,
        Math.floor(progress * routeResult.instructions.length)
      );
      setCurrentStepIndex(stepIdx);
    }
  }, [rawPoints, routeResult, onArrival]);

  // Avançar manualmente ou por passo físico
  const stepForward = useCallback((meters: number = 1.0) => {
    if (totalLengthPxRef.current === 0) return;
    const totalMeters = floorSegment?.distanceMeters || routeResult?.totalDistanceMeters || 120;
    const pxPerMeter = totalLengthPxRef.current / totalMeters;
    const deltaPx = meters * pxPerMeter;

    distanceTraveledPxRef.current += deltaPx;
    updatePositionAtDistance(distanceTraveledPxRef.current);
    setMetersSinceAnchor((m) => m + meters);

    setIsMoving(true);
    setSpeedKmh(4.5);

    // Haptic feedback suave ao dar passo
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try { navigator.vibrate(35); } catch { /* ignore */ }
    }
  }, [routeResult, floorSegment?.distanceMeters, updatePositionAtDistance]);

  const handleStep = useCallback((stepM: number, simulated: boolean) => {
    setStepsDetectedCount((c) => c + 1);
    setLastStepAt(Date.now());
    const advance = simulated || !stepFilterRef.current ? stepM : stepFilterRef.current(stepM);
    if (advance > 0) stepForward(advance);
  }, [stepForward]);

  // Simulação para demonstração: gera passos de caminhada normal e usa o mesmo caminho dos passos reais.
  useEffect(() => {
    if (!isSimulating) return;
    setIsMoving(true);
    setSpeedKmh(Math.round(SIM_CADENCE * SIM_STEP_M * simulationSpeed * 3.6));
    const id = window.setInterval(() => {
      if (totalLengthPxRef.current > 0 && distanceTraveledPxRef.current >= totalLengthPxRef.current) {
        setIsSimulating(false);
        setIsMoving(false);
        setSpeedKmh(0);
        return;
      }
      handleStep(SIM_STEP_M, true);
    }, 1000 / (SIM_CADENCE * simulationSpeed));
    return () => window.clearInterval(id);
  }, [isSimulating, simulationSpeed, handleStep]);


  // Sensores Reais do Celular (Acelerômetro e Bússola)
  useEffect(() => {
    if (!sensorActive || typeof window === 'undefined') return;

    const detector = new StepDetector();
    const handleDeviceMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity;
      if (!acc || acc.x === null || acc.y === null || acc.z === null) return;
      setMotionAlive(true);
      const step = detector.feed(Math.hypot(acc.x, acc.y, acc.z), e.timeStamp || performance.now());
      if (step) handleStep(step.lengthM, false);
    };

    // A bússola fica em useCompass: aqui `heading` é sempre a direção da rota no referencial da planta.
    window.addEventListener('devicemotion', handleDeviceMotion);
    return () => {
      window.removeEventListener('devicemotion', handleDeviceMotion);
    };
  }, [sensorActive, handleStep]);

  // Solicitar permissão de sensores para iOS Safari
  const requestSensorPermission = async () => {
    if (motionPermission() === 'granted') {
      setSensorActive(true);
      return;
    }
    if (motionPermission() === 'denied') return;
    if (
      typeof DeviceMotionEvent !== 'undefined' &&
      // @ts-expect-error requestPermission é da API do iOS 13+
      typeof DeviceMotionEvent.requestPermission === 'function'
    ) {
      try {
        // @ts-expect-error requestPermission
        const perm = await DeviceMotionEvent.requestPermission();
        if (perm === 'granted') setSensorActive(true);
      } catch (err) {
        console.warn('Erro ao pedir permissão de sensor:', err);
      }
    } else {
      // Android e navegadores padrão que não exigem permissão explícita
      setSensorActive(true);
    }
  };

  /** Reposiciona a pessoa no ponto da rota mais próximo de `p` (ex.: depois de ler uma placa no caminho). */
  const jumpToPoint = useCallback((p: Point) => {
    if (rawPoints.length < 2) return;
    let best = { d: Infinity, along: 0 };
    let acc = 0;
    for (let i = 0; i < rawPoints.length - 1; i++) {
      const a = rawPoints[i];
      const b = rawPoints[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const t = len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len))) : 0;
      const d = Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
      if (d < best.d) best = { d, along: acc + len * t };
      acc += len;
    }
    distanceTraveledPxRef.current = best.along;
    updatePositionAtDistance(best.along);
    setMetersSinceAnchor(0);
    setAutoFollow(true);
  }, [rawPoints, updatePositionAtDistance]);

  const startSimulation = () => setIsSimulating(true);
  const pauseSimulation = () => {
    setIsSimulating(false);
    setIsMoving(false);
    setSpeedKmh(0);
  };

  const recenter = () => setAutoFollow(true);

  const reset = () => {
    distanceTraveledPxRef.current = 0;
    updatePositionAtDistance(0);
    setIsSimulating(false);
    setIsMoving(false);
    setSpeedKmh(0);
    setAutoFollow(true);
    setHasArrived(false);
  };

  return {
    currentPosition,
    heading,
    currentStepIndex,
    remainingDistanceMeters: remainingDistance,
    remainingTimeMinutes: remainingTime,
    progressPercent,
    isMoving,
    speedKmh,
    isSimulating,
    simulationSpeed,
    setSimulationSpeed,
    sensorActive,
    stepsDetectedCount,
    traversedPath,
    remainingPath,
    autoFollow,
    setAutoFollow,
    hasArrived,
    stepForward,
    jumpToPoint,
    metersSinceAnchor,
    lastStepAt,
    motionAlive,
    startSimulation,
    pauseSimulation,
    requestSensorPermission,
    recenter,
    reset
  };
}
