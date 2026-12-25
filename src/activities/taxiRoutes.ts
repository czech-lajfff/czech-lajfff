/** Fotopasové body ve směru vyhlídkové jízdy podle Královské cesty. */
export const ROYAL_ROUTE_STOP_IDS = ['prasna', 'orloj', 'karluv-most', 'mm-vez'] as const;

export function taxiTourStopCount(rank: number): number {
  const level = Number.isFinite(rank) ? Math.floor(rank) : 1;
  return Math.min(ROYAL_ROUTE_STOP_IDS.length, Math.max(2, level + 1));
}

/** Vybere souvislý úsek trasy s nejbližším prvním cílem; pořadí památek nemění. */
export function nearestRoyalRouteSegment<T extends { x: number; z: number }>(
  from: { x: number; z: number }, route: readonly (T | null)[], count: number,
): T[] {
  if (!Number.isSafeInteger(count) || count < 2 || count > route.length) return [];

  let best: T[] = [], bestDistance = Infinity;
  for (let start = 0; start + count <= route.length; start++) {
    const candidate = route.slice(start, start + count);
    if (candidate.some(point => point === null)) continue;
    const first = candidate[0];
    if (!first) continue;
    const d = Math.hypot(first.x - from.x, first.z - from.z);
    if (d < bestDistance) {
      bestDistance = d;
      best = candidate as T[];
    }
  }
  return best;
}
