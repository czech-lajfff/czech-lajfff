// Oficiální rozpisy a odhady pro jiné roky: docs/ATTRACTIONS.md (#203).
import { sunTimes } from '../city/sun';
import type { Day, Hours } from './calendar';

const monthDay = ({ m, d }: Day) => m * 100 + d;
const weekday = ({ y, m, d, wd }: Day) => wd ?? new Date(y, m - 1, d).getDay();

export const CASTLE_CIRCUIT_PRICE = 450;
export const SOUTH_TOWER_PRICE = 200;
export const JOSEFOV_PRICE = 600;

export function cathedralHours(day: Day): Hours {
  const md = monthDay(day);
  let open = weekday(day) === 0 ? 12 : 9, close = 17;
  if (day.y === 2026) {
    if (md === 1217 || md === 1229) close = 16;
    if (md === 1224) { open = 9; close = 12; }
    if (md === 1225) { open = 13; close = 15.5; }
    if (md === 1226) open = 12.5;
    if (md === 1231) close = 15;
  }
  if (day.y === 2027 && md === 101) open = 12.5;
  return { open, close, lastEntry: close - 20 / 60 };
}

/** Great South Tower hours (Prague Castle / Prague City Tourism); closed with the Castle on 24 Dec 2026, last admission 30 min before closing. */
export function southTowerHours(day: Day): Hours | null {
  if (day.y === 2026 && day.m === 12 && day.d === 24) return null;
  const close = day.m >= 4 && day.m <= 10 ? 18 : 17;
  return { open: 10, close, lastEntry: close - 0.5 };
}

const JOSEFOV_CLOSED_2026 = [402, 403, 408, 409, 522, 913, 921, 927, 1004];

export function josefovHours(day: Day, oldNew = false): Hours | null {
  const wd = weekday(day), md = monthDay(day);
  if (wd === 6 || (day.y === 2026 && JOSEFOV_CLOSED_2026.includes(md))) return null;
  let open = 9, close = md >= 501 && md <= 831 ? 19 : md >= 401 && md <= 1017 ? 18 : oldNew ? 17 : 16.5;
  if (md === 101 && (day.y === 2026 || day.y === 2027)) { open = 11; close = 16.5; }
  if (md === 1224 && day.y === 2026) close = 14;
  if (oldNew && md === 723 && day.y === 2026) open = 11;
  // Muzeum uvádí přibližně hodinu před šabatem; hra bere západ Slunce a zaokrouhluje na minutu.
  if (oldNew && wd === 5) close = Math.min(close, Math.round(sunTimes(day.y, day.m, day.d).set * 60 - 60) / 60);
  return { open, close };
}

/** Vstupenka včetně dne nákupu platí tři otevírací dny, ne tři kalendářní dny. */
export function josefovTicketUntil(day: Day): Day {
  const date = new Date(day.y, day.m - 1, day.d);
  let remaining = 2, next = day;
  while (remaining > 0) {
    date.setDate(date.getDate() + 1);
    next = { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(), wd: date.getDay() };
    if (josefovHours(next)) remaining--;
  }
  return next;
}
