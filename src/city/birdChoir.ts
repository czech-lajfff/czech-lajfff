// Který pták se ozývá: podle měsíce, výšky Slunce, místa a počasí. Čistá logika; doby zpěvu viz docs/ZVUK.md.
import { clamp01, smoothstep } from '../core/util';
import type { AmbientCtx, AmbientEnv } from './ambienceMix';

export type BirdName = 'blackbird' | 'chaffinch' | 'redstart' | 'nightingale' | 'greatTit' | 'sparrow' | 'robin' | 'gull' | 'owl';
export const BIRDS: readonly BirdName[] = ['blackbird', 'chaffinch', 'redstart', 'nightingale', 'greatTit', 'sparrow', 'robin', 'gull', 'owl'];
export type BirdRates = Record<BirdName, number>;
export const noBirds = (): BirdRates => Object.fromEntries(BIRDS.map((b) => [b, 0])) as BirdRates;

/** Plná aktivita mezi `from` a `to` (desetinný měsíc, 0 = 1. ledna), náběh a doběh `ramp` měsíce. */
const season = (m: number, from: number, to: number, ramp = 0.5) => smoothstep(from - ramp, from, m) * (1 - smoothstep(to, to + ramp, m));

/** Průměrný počet slok za sekundu v okolí posluchače. `gulls` je aktivita racků z faunaCalendar. */
export function birdRates(c: AmbientCtx, env: Pick<AmbientEnv, 'park' | 'traffic' | 'water' | 'crowd'>, gulls: number, out: BirdRates): BirdRates {
  const m = c.month + (c.day - 1) / 31, el = c.elevation, morning = c.hour < 12;
  const calm = (1 - 0.9 * clamp01(c.rain * 1.4)) * (1 - 0.8 * clamp01(c.snow * 1.5)) * (1 - 0.6 * clamp01(c.wind / 14)) * (1 - 0.5 * env.traffic);
  const day = smoothstep(-3, 4, el), night = 1 - smoothstep(-8, -4, el);
  // Ranní sbor začíná za svítání a do dvou hodin po východu slábne, večerní je kratší.
  const chorus = smoothstep(-8, -4, el) * (1 - smoothstep(6, 22, el)) * (morning ? 1 : 0.6);
  const midday = 1 - 0.55 * smoothstep(35, 58, el);
  const { park } = env, houses = 1 - park;
  out.blackbird = 0.2 * season(m, 2.2, 6.4) * Math.max(chorus * 1.5, 0.3 * day * midday) * (0.45 + 0.55 * park) * calm;
  out.redstart = 0.1 * (season(m, 3, 6.3) + 0.5 * season(m, 8.2, 9.3)) * Math.max(chorus * 1.3, 0.4 * day * midday) * houses * calm;
  out.chaffinch = 0.13 * season(m, 2.3, 6) * day * midday * (0.1 + 0.9 * park) * calm;
  out.nightingale = 0.12 * season(m, 3.7, 5.3, 0.25) * Math.max(night, 0.35 * chorus) * smoothstep(0.6, 1, park) * calm;
  out.greatTit = (0.13 * season(m, 1, 5, 0.8) + 0.02) * day * midday * (0.35 + 0.65 * park) * calm;
  out.sparrow = 0.09 * (0.45 + 0.55 * season(m, 2.5, 8, 1)) * day * midday * (0.35 + 0.65 * houses) * (0.6 + 0.4 * env.crowd) * calm;
  // Červenka zpívá i na podzim a za mírných zimních dnů, mlčí hlavně při letním pelichání.
  out.robin = 0.08 * (1 - 0.85 * season(m, 6, 7.2)) * smoothstep(-6, 3, c.temp) * Math.max(chorus * 1.4, 0.35 * day) * (0.1 + 0.9 * park) * calm;
  out.gull = 0.09 * clamp01(gulls) * day * smoothstep(0.15, 0.6, env.water) * calm;
  // Puštík houká hlavně na podzim a koncem zimy, jen ve větší zeleni a dál od rušných silnic.
  out.owl = 0.03 * night * (0.35 + 0.65 * Math.max(season(m, 0.8, 3), season(m, 8.5, 10.7))) * smoothstep(0.6, 1, park) * (1 - env.traffic) * calm;
  return out;
}
