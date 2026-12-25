import { modeRules, type GameMode } from '../core/gameMode';
import type { Day } from './calendar';

const OPEN_HOUR = 10;
const CLOSE_HOUR = 17;

/**
 * Fictional Sports-mode dates: the first weekend in July and August, 10:00–17:00.
 * The real Prague operation is outside the game map, so this is not offered in Real life mode.
 */
export function bungeeEventOpen(mode: GameMode, day: Day, hour: number): boolean {
  if (!modeRules[mode].bungee || (day.m !== 7 && day.m !== 8) || hour < OPEN_HOUR || hour >= CLOSE_HOUR) return false;
  const firstWeekday = new Date(Date.UTC(day.y, day.m - 1, 1)).getUTCDay();
  const firstSaturday = 1 + (6 - firstWeekday + 7) % 7;
  return day.d === firstSaturday || day.d === firstSaturday + 1;
}
