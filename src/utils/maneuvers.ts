import type { BuildingMap, Point, RouteResult, VerticalType } from '../types/map';

export type Turn = 'left' | 'right' | 'back';

export interface Maneuver {
  turn: Turn;
  /** Distância, em unidades do mapa, da posição atual até o ponto da curva. */
  distancePx: number;
  /** Onde a curva acontece (um vértice da rota). */
  vertex: Point;
}

export function pathLength(path: Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  return total;
}

/**
 * Próxima curva de verdade ao longo da rota, calculada pela geometria (não por texto).
 * `path[0]` é a posição atual; os demais pontos são os vértices que faltam. Devolve null se o resto é reto.
 * No mapa o eixo Y cresce para baixo, então produto vetorial positivo = curva à direita.
 */
export function nextManeuver(path: Point[], minAngleDeg = 30): Maneuver | null {
  let walked = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1];
    const b = path[i];
    const c = path[i + 1];
    const inX = b.x - a.x;
    const inY = b.y - a.y;
    const outX = c.x - b.x;
    const outY = c.y - b.y;
    const inLen = Math.hypot(inX, inY);
    const outLen = Math.hypot(outX, outY);
    walked += inLen;
    // Trecho de entrada quase nulo (a pessoa está em cima do vértice): a direção não é confiável, segue adiante.
    if (inLen < 0.5 || outLen < 0.5) continue;
    const angle = (Math.atan2(inX * outY - inY * outX, inX * outX + inY * outY) * 180) / Math.PI;
    if (Math.abs(angle) < minAngleDeg) continue;
    return { turn: Math.abs(angle) > 150 ? 'back' : angle > 0 ? 'right' : 'left', distancePx: walked, vertex: b };
  }
  return null;
}

/** Distância para falar/mostrar: de 5 em 5 m quando longe, metro a metro quando perto. */
export function roundMeters(m: number): number {
  return m > 20 ? Math.round(m / 5) * 5 : Math.max(1, Math.round(m));
}


export type RouteLeg =
  | { kind: 'walk'; floorId: string; floorName: string; floorShort: string; meters: number }
  | { kind: 'connector'; name: string; type: VerticalType; up: boolean; toFloorName: string; toFloorShort: string };

/** Trajeto em trechos legíveis: "Térreo 85 m → Elevador de Serviço 2 (sobe) → Piso 2 40 m". */
export function routeLegs(map: BuildingMap, route: RouteResult): RouteLeg[] {
  const floor = (id: string) => map.floors.find((f) => f.id === id);
  const vertical = route.instructions.filter((i) => i.connector);
  const legs: RouteLeg[] = [];
  route.floorSegments.forEach((seg, idx) => {
    const f = floor(seg.floorId);
    legs.push({ kind: 'walk', floorId: seg.floorId, floorName: f?.name ?? '', floorShort: f?.shortName || f?.name || '', meters: seg.distanceMeters });
    const c = vertical[idx]?.connector;
    if (c && idx < route.floorSegments.length - 1) {
      const to = floor(c.toFloorId);
      legs.push({ kind: 'connector', name: c.name, type: c.type, up: c.up, toFloorName: to?.name ?? '', toFloorShort: to?.shortName || to?.name || '' });
    }
  });
  return legs;
}

export const CONNECTOR_LABEL: Record<VerticalType, string> = {
  elevator: 'Elevador',
  escalator: 'Escada rolante',
  stairs: 'Escada',
  ramp: 'Rampa',
};

/** Ângulo de A→B no referencial da planta, em graus no sentido horário a partir do "para cima". */
export function mapAngleDeg(a: Point, b: Point): number {
  return ((Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI + 360) % 360;
}

/** Direção da bússola (0 = norte) de A→B, sabendo para onde aponta o "para cima" da planta. */
export function compassBearing(northDeg: number, a: Point, b: Point): number {
  return (northDeg + mapAngleDeg(a, b)) % 360;
}

/** Quanto girar a partir de onde o celular aponta para ficar de frente para `bearing`: -180..180 (positivo = direita). */
export function relativeTurn(bearing: number, heading: number): number {
  const d = (((bearing - heading) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

/** Medição de norte: a pessoa olha de A para B com o celular; a bússola dá `heading`. */
export function northFromMeasurement(heading: number, a: Point, b: Point): number {
  return Math.round(((heading - mapAngleDeg(a, b)) % 360 + 360) % 360);
}
