// Doporučení z krátkého průletu ve Vysoké (flight.ts). Čistá logika, test tests/unit/flightRecommend.test.ts.
import type { StartChoice } from '../settings/startChoice';
import type { Summary } from './stats';

/** pod tímto průměrem nebo nejhorším procentem je lepší nechat plynulost hlídat Auto */
const SMOOTH_FPS = 45, SMOOTH_LOW = 25;
/** Ultra jen s rezervou: obraz drží 60 Hz, procesor má volno a zařízení má samostatnou grafickou kartu */
const ULTRA_FPS = 57, ULTRA_CPU_MS = 9;

export function recommend(s: Summary, strong: boolean, software: boolean): StartChoice {
  if (software || s.fps < SMOOTH_FPS || s.low1 < SMOOTH_LOW) return 'performance';
  return strong && s.fps >= ULTRA_FPS && s.cpu <= ULTRA_CPU_MS ? 'ultra' : 'high';
}
