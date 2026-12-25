// Co lidé v některé dny nesou v ruce: v adventu papírovou tašku s dárky, na Velikonoční pondělí pomlázku. Čistá logika bez three.js,
// kreslí PedRender. Zvyky jsou skutečné, podíly náš odhad (docs/DEMOGRAFIE.md).
import { easterSunday, addDays, ymd, type Day } from '../attractions/calendar';
import { mulberry32 } from '../core/util';
import type { BodyKind } from '../people/archetypes';
import type { Occasion } from '../people/wear';

export type Carried = 'gift' | 'willow';
/** barvy tašek bez potisku: hnědý papír nejčastěji */
export const GIFT_COLORS = [0xb08d62, 0xb08d62, 0xa8322d, 0x2f5a43, 0xe4ddd0, 0x2c3c58, 0xb99648] as const;
export const GIFT_SHARE = 0.1, GIFT_MARKET_SHARE = 0.2, WILLOW_SHARE = 0.12;

/** `market` = náměstí s trhy a jejich okolí, `local` = není turista */
export function seasonalCarry(p: { seed: number; kind: BodyKind; female: boolean }, why: Occasion, at: { day: Day; hour: number; market: boolean; local: boolean; /** vede psa: vodítko má v levé ruce, sáček v pravé */ dog?: boolean }): Carried | null {
  if (at.dog) return null;
  const r = mulberry32(p.seed ^ 0x6d2b11)(), { day, hour } = at;
  if (day.m === 12 && day.d <= 24) {
    if (p.kind === 'child' || !(why === 'everyday' || why === 'office' || why === 'tourist')) return null;
    // na Štědrý den se zavírá po poledni
    return hour >= 10 && hour < (day.d === 24 ? 14 : 21) && r < (at.market ? GIFT_MARKET_SHARE : GIFT_SHARE) ? 'gift' : null;
  }
  if (day.m !== 3 && day.m !== 4) return null;
  // na koledu chodí chlapci a muži dopoledne
  return ymd(day) === ymd(addDays(easterSunday(day.y), 1)) && at.local && !p.female && p.kind !== 'senior' && (why === 'everyday' || why === 'park') && hour >= 7 && hour < 13 && r < WILLOW_SHARE * (p.kind === 'child' ? 3 : 1) ? 'willow' : null;
}
