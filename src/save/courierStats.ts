export interface CourierStats {
  /** skutečná předání zákazníkovi */
  deliveries: number;
  /** zásilky, které zákazník zrušil pro pozdní doručení; ve starších uložených postupech pole chybí */
  cancelled?: number;
  ratingSum: number;
  earned: number;
  last: { stars: number; reward: number } | null;
}

const count = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const record = (x: unknown): Record<string, unknown> => x !== null && typeof x === 'object' ? x as Record<string, unknown> : {};

export function courierStats(raw?: unknown): CourierStats {
  const s = record(raw), last = record(s.last);
  return {
    deliveries: count(s.deliveries) ? s.deliveries : 0,
    ...(count(s.cancelled) && s.cancelled > 0 ? { cancelled: s.cancelled } : {}),
    ratingSum: count(s.ratingSum) ? s.ratingSum : 0,
    earned: count(s.earned) ? s.earned : 0,
    last: count(last.stars) && last.stars >= 1 && last.stars <= 5 && count(last.reward) ? { stars: last.stars, reward: last.reward } : null,
  };
}

/** Hodnotí každý zákazník, doručená i zrušená zásilka. */
export const courierRatings = (s: CourierStats): number => s.deliveries + (s.cancelled ?? 0);

export function addDelivery(s: CourierStats, stars: number, reward: number): void {
  s.deliveries++;
  s.ratingSum += stars;
  s.earned += reward;
  s.last = { stars, reward };
}

/** Nedoručené zásilky: jedna hvězda od každého zákazníka, žádná odměna ani předání. */
export function addCancelled(s: CourierStats, parcels: number): void {
  s.cancelled = (s.cancelled ?? 0) + parcels;
  s.ratingSum += parcels;
  s.last = { stars: 1, reward: 0 };
}
