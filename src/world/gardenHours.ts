import { publicHoliday, weekday, type Day } from '../attractions/calendar';

/** Běžná sezóna podle Senátu, včetně zveřejněných výjimek roku 2026 (odkazy v docs/ATTRACTIONS.md). */
export function gardenOpen(day: Day, hour: number): boolean {
  if (day.m < 4 || day.m > 10) return false;
  if (day.y === 2026 && day.m === 10) return hour >= 9 && hour < 17;
  if (day.y === 2026 && day.m === 5 && day.d === 8) return hour >= 7 && hour < 19;
  const wd = weekday(day);
  return hour >= (publicHoliday(day) || wd === 0 || wd === 6 ? 9 : 7) && hour < 19;
}
