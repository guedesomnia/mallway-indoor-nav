import type { MallLocation } from '../types/map';

const EARTH_RADIUS_M = 6_371_000;

/** Distância em metros entre dois pontos (fórmula de haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type Presence = { kind: 'inside' } | { kind: 'outside'; distanceM: number };

/**
 * Só afirma "fora" quando é certo: o círculo de precisão inteiro do GPS está fora do raio do shopping.
 * Dentro de prédio o GPS erra muito; na dúvida, a pessoa entra (barrar quem está lá é pior que deixar passar).
 */
export function classifyPresence(mall: MallLocation, pos: { lat: number; lng: number; accuracyM: number }): Presence {
  const d = distanceMeters(mall, pos);
  const accuracy = Number.isFinite(pos.accuracyM) && pos.accuracyM > 0 ? pos.accuracyM : 0;
  return d - accuracy > mall.radiusM ? { kind: 'outside', distanceM: d } : { kind: 'inside' };
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 10_000) return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  return `${Math.round(m / 1000)} km`;
}
