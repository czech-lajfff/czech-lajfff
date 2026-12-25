// Čistá logika míchání ambientních zvuků města podle místa, času a počasí.

import { faunaCalendar, type FaunaConditions } from './faunaCalendar';
import { clamp01 } from '../core/util';

/** vlastnosti okolí hráče (0–1), měřené sondou v Ambience */
export interface AmbientEnv {
  /** blízkost hlavních silnic */
  traffic: number;
  /** pěší ruch (náměstí, pěší zóny, obchody a hospody) */
  crowd: number;
  /** blízkost Vltavy */
  water: number;
  /** park, les, zahrada */
  park: number;
  /** výška kamery nad terénem v metrech (vítr na vyhlídkách) */
  height: number;
  /** nejbližší jedoucí tramvaj: hlasitost 0–1 */
  tram: number;
}

export type AmbientCtx = FaunaConditions;

export interface AmbientLevels {
  traffic: number;
  crowd: number;
  steps: number;
  river: number;
  birds: number;
  wind: number;
  rain: number;
  tram: number;
}

const lerpTable = (t: number[], h: number) => {
  const x = ((h % 24) + 24) % 24;
  const i = Math.floor(x), f = x - i;
  return t[i] + (t[(i + 1) % 24] - t[i]) * f;
};

/** intenzita provozu během dne (0–1) */
const TRAFFIC_DAY = [0.18, 0.12, 0.1, 0.1, 0.15, 0.35, 0.65, 0.95, 1, 0.9, 0.85, 0.85, 0.85, 0.85, 0.9, 0.95, 1, 1, 0.9, 0.75, 0.6, 0.5, 0.4, 0.28];
/** pěší ruch během dne (0–1) */
export const CROWD_DAY = [0.18, 0.1, 0.06, 0.05, 0.05, 0.1, 0.25, 0.55, 0.7, 0.8, 0.9, 1, 1, 1, 1, 1, 1, 1, 0.95, 0.85, 0.7, 0.55, 0.4, 0.28];

export function ambienceMix(env: AmbientEnv, c: AmbientCtx, birdsong = faunaCalendar(c).birdsong): AmbientLevels {
  const muffle = 1 - 0.4 * c.snow; // sníh tlumí zvuk města
  const dayTraffic = lerpTable(TRAFFIC_DAY, c.hour);
  const dayCrowd = lerpTable(CROWD_DAY, c.hour);
  const wetCrowd = 1 - 0.5 * c.rain - 0.25 * c.snow;
  // vzdálený ruch města je slyšet všude, blízká silnice přidá
  const traffic = clamp01((0.18 + 0.82 * env.traffic) * dayTraffic * muffle * (1 + 0.15 * c.rain));
  const crowd = clamp01(env.crowd * dayCrowd * wetCrowd * muffle);
  const steps = clamp01(env.crowd * dayCrowd * wetCrowd * 1.2);
  const river = clamp01(env.water * (1 - 0.3 * c.rain));
  const birds = clamp01(birdsong * (0.15 + 0.85 * env.park) * (1 - 0.6 * env.traffic));
  const wind = clamp01(Math.pow(clamp01(c.wind / 12), 1.3) * (0.55 + 0.45 * clamp01(env.height / 60)) + 0.05 * clamp01(env.height / 40));
  const rain = clamp01(c.rain);
  const tram = clamp01(env.tram);
  return { traffic, crowd, steps, river, birds, wind, rain, tram };
}
