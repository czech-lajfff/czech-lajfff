import { addDays, easterSunday, isOpenAt, weekday, ymd, type Day, type Hours } from '../attractions/calendar';

const RETAIL_HOLIDAYS = new Set([101, 508, 928, 1028, 1225, 1226]);

/** Hodiny obchodní pasáže, ne hypermarketu, kina či jednotlivých restaurací. Zdroje v docs/visuals/obchodni-centrum.md. */
export function mallHours(day: Day): Hours | null {
  const md = day.m * 100 + day.d;
  if (RETAIL_HOLIDAYS.has(md) || (weekday(day) === 1 && ymd(day) === ymd(addDays(easterSunday(day.y), 1)))) return null;
  return { open: 9, close: md === 1224 ? 12 : ymd(day) === 20261231 ? 14 : 21 };
}

/** V poledne o víkendu přijde víc lidí; ve všední dny je špička odpoledne po práci. */
export function mallVisitors(day: Day, hour: number, hours = mallHours(day)): number {
  if (!isOpenAt(hours, hour)) return 0;
  const weekend = weekday(day) === 0 || weekday(day) === 6;
  if (hour < 11) return weekend ? 9 : 5;
  if (hour < 15) return weekend ? 18 : 11;
  if (hour < 19) return weekend ? 16 : 17;
  return 7;
}

export const mallChristmas = (day: Day): boolean => day.m === 12;
