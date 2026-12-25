// Dispečink taxi: druhy cestujících a nabídka zakázek podle stupně, posledních hodnocení a hodiny. Čistá logika bez světa.
export type TaxiKind = 'tour' | 'hurry' | 'plain' | 'family';
export type DispatchClass = 'short' | 'long' | 'night';

/** Druh cestujícího z náhodného čísla 0–1. Poměr je odhad, ne statistika dopravců. */
export const taxiKind = (r: number): TaxiKind => (r < 0.3 ? 'hurry' : r < 0.55 ? 'plain' : r < 0.7 ? 'family' : 'tour');

/** vzdušná vzdálenost cíle od vyzvednutí (m) */
export const DISPATCH_RANGE: Record<DispatchClass, readonly [number, number]> = { short: [400, 2600], long: [2600, 8000], night: [1800, 6500] };
/** po této době si zakázku vezme jiný vůz (s) */
export const DISPATCH_LIFE = 240;
/** dál od vozu než tolik metrů nabídka zmizí */
export const DISPATCH_REACH = 1500;

export const isNight = (hour: number): boolean => hour >= 22 || hour < 5;

/** Průměr posledních pěti jízd; nový řidič do tří jízd hodnocení nemá. */
export function recentAverage(recent: readonly number[] | undefined): number | null {
  return recent && recent.length >= 3 ? recent.reduce((a, b) => a + b, 0) / recent.length : null;
}

/** Zakázky, které dispečink řidiči nabídne. Špatné hodnocení nabídku zkrátí a vezme dlouhé jízdy, dobré ji rozšíří. */
export function dispatchPlan(rank: number, average: number | null, hour: number): DispatchClass[] {
  const good = average === null ? 0 : average >= 4.5 ? 1 : average < 3.5 ? -1 : 0;
  const n = Math.max(1, 1 + Math.min(3, Math.max(1, rank)) + good), long = rank >= 2 && good >= 0;
  return Array.from({ length: n }, (_, i) => (i % 2 === 0 ? (isNight(hour) ? 'night' : 'short') : long ? 'long' : isNight(hour) && i % 4 === 1 ? 'night' : 'short'));
}

/** Pauza mezi nabídkami za jízdy (s): řidiči se špatným hodnocením volají zákazníci méně. */
export const offerDelay = (average: number | null): number => (average === null || average >= 3.5 ? 4 : average >= 2.5 ? 12 : 25);
