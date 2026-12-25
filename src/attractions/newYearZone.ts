import { newYearPhase } from './calendar';
import type { GameTime } from '../core/GameTime';

type Clock = Pick<GameTime, 'today' | 'hours'>;
/** Obálky mostovek z world/base.bin (Karlův most, Mánesův most a most Legií).
 * Okraj zahrnuje nástupy a okolní chodník; vůz potřebuje svůj delší kreslicí dosah. */
export function newYearZone(time: Clock, p: { x:number; z:number }, margin = 80): boolean {
  if (time.hours >= 2 && time.hours < 22) return false;
  const { x, z } = p;
  const nearby = x*x + z*z < (65 + margin)**2 ||
    (x >= -1013-margin && x <= -555+margin && z >= 36-margin && z <= 147+margin) ||
    (x >= -705-margin && x <= -517+margin && z >= -254-margin && z <= -198+margin) ||
    (x >= -947-margin && x <= -602+margin && z >= 679-margin && z <= 694+margin);
  return nearby && newYearPhase(time.today, time.hours) !== 'none';
}
