import { fmtNum } from '../i18n';

/** čas závodu m:ss, v cíli i se setinami */
export function raceTime(seconds: number, fine = true): string {
  const s = Math.max(0, seconds), m = Math.floor(s / 60);
  if (!fine) return `${m}:${String(Math.floor(s) % 60).padStart(2, '0')}`;
  const rest = Math.floor((s % 60) * 100) / 100;
  return `${m}:${rest < 10 ? '0' : ''}${fmtNum(rest, 2, 2)}`;
}
