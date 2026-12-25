import type { Rating } from './MissionRunner';

/** Hasič v pražské platové sféře 2025: 59 004 Kč/měs. / 174 h ≈ 339 Kč/h (docs/ECONOMY.md). */
export const FIRE_HOURLY_RATE = 339;
/** Výjezd bez konce nevydělává dál. */
export const MAX_PAID_SECONDS = 3600;
/** Spotřeba, nad kterou se hodně vody minulo cíl; plná nádrž má 4 000 l. */
const WASTEFUL_LITRES = 2000;

export interface FireResult { seconds: number; driveSeconds: number; meters: number; water: number; impacts: number }

/** Odpracovaná mzda je zaručená; pomalý dojezd, nárazy a plýtvání vodou sníží jen hvězdy. */
export function fireRating(r: FireResult): Rating {
  const pay = Number.isFinite(r.seconds) && r.seconds > 0 ? Math.round(FIRE_HOURLY_RATE * Math.min(r.seconds, MAX_PAID_SECONDS) / 3600) : 0;
  // Průměr 25 km/h ve městě a minuta na nástup do vozu.
  const late = r.driveSeconds > r.meters / (25 / 3.6) + 60;
  const stars = 5 - Number(late) - Math.min(2, r.impacts) - Number(r.water > WASTEFUL_LITRES);
  return { stars: Math.max(1, stars), pay, tip: 0, protectedPay: pay };
}
