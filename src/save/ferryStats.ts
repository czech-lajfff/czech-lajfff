export interface FerryStats {
  trips: number;
  passengers: number;
  best: number;
  earned: number;
}

const count = (x: unknown, max = Number.MAX_SAFE_INTEGER): number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 ? Math.min(max, x) : 0;

/** Pro starší save bez tohoto pole je výchozí historie prázdná. Rozjetý spoj se neukládá. */
export function readFerryStats(value?: unknown): FerryStats {
  const s = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return { trips: count(s.trips), passengers: count(s.passengers), best: count(s.best, 100), earned: count(s.earned) };
}
