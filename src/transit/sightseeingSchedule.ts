// Místní pražské hodiny, ne živá rezervace. Zdroje a rozdíl mezi 50 a 60 minutami:
// docs/visuals/vyhlidkova-plavba.md.
const MIN = 60;
export const BOARDING_WINDOW = 5 * MIN;
const REGULAR = { kind: 'regular', price: 450, duration: 50 * MIN } as const;
const ADVENT = { kind: 'advent', price: 650, duration: 60 * MIN } as const;
export type Sailing = (typeof REGULAR | typeof ADVENT) & { departure: number };

const DAILY: readonly Sailing[] = Array.from({ length: 9 }, (_, i) => ({
  ...REGULAR, departure: (11 + i) * 60 * MIN,
}));
const CHRISTMAS: Sailing = { ...ADVENT, departure: (15 * 60 + 30) * MIN };

export function nextSailing(date: { y: number; m: number; d: number }, seconds: number): Sailing | undefined {
  const ordinary = DAILY.find(s => s.departure > seconds);
  const advent = date.y === 2026 && (date.m === 11 && [28, 29].includes(date.d)
    || date.m === 12 && [5, 6, 12, 13, 19, 20].includes(date.d));
  return advent && CHRISTMAS.departure > seconds && (!ordinary || CHRISTMAS.departure < ordinary.departure)
    ? CHRISTMAS : ordinary;
}

export function boardingOpen(sailing: Sailing, seconds: number): boolean {
  const left = sailing.departure - seconds;
  return left > 0 && left <= BOARDING_WINDOW;
}

export type Voyage =
  | { phase: 'boarding'; departureAt: number; duration: number }
  | { phase: 'sailing'; departureAt: number; elapsed: number; duration: number }
  | { phase: 'arrived' };

export function advanceVoyage(voyage: Voyage, now: number): Voyage {
  if (voyage.phase === 'arrived') return voyage;
  // Jízdní řád drží skutečný čas i při pomalém snímkování nebo po návratu do skryté karty.
  const elapsed = Math.max(now - voyage.departureAt, voyage.phase === 'sailing' ? voyage.elapsed : -Infinity);
  if (elapsed < 0) return voyage;
  if (elapsed >= voyage.duration) return { phase: 'arrived' };
  return { phase: 'sailing', departureAt: voyage.departureAt, elapsed, duration: voyage.duration };
}
