import type { Day, Hours } from './calendar';

/** Official opening exceptions announced for 2026 and New Year's Day 2027. */
const SPECIAL_2026: Readonly<Record<number, Hours | null>> = {
  101: null,
  403: { open: 10, close: 18 },
  406: null,
  501: { open: 10, close: 18 },
  508: { open: 10, close: 18 },
  705: { open: 10, close: 18 },
  706: null,
  928: null,
  1028: { open: 10, close: 18 },
  1117: { open: 10, close: 18 },
  1224: null,
  1225: null,
  1226: { open: 10, close: 18 },
  1231: { open: 10, close: 16 },
};

/** NGP: Tuesday–Sunday 10:00–18:00; only published 2026 holiday exceptions are special-cased. */
export function anezskyHours(day: Day): Hours | null {
  const date = day.m * 100 + day.d;
  if (day.y === 2026 && Object.hasOwn(SPECIAL_2026, date)) return SPECIAL_2026[date] ?? null;
  if (day.y === 2027 && date === 101) return null;
  const weekday = day.wd ?? new Date(day.y, day.m - 1, day.d).getDay();
  return weekday === 1 ? null : { open: 10, close: 18 };
}
