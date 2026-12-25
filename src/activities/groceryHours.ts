// Otevírací doba obchodů podle opening_hours z OSM a zákaz prodeje o svátcích pro velké prodejny.
// Zákon č. 223/2016 Sb. ve znění od 21. 11. 2019, ověřeno 24. 12. 2026: https://www.zakonyprolidi.cz/cs/2016-223#p1
import type { Grocery } from '../data/groceries';
import { DAY_SECONDS, isCzechHoliday, openingStatus, retailBanFrom, type OpeningDay, type OpeningStatus } from './openingHours';

type Span = readonly [open: number, close: number]; // minuty ode dne začátku; nad 1440 = následující ráno
/** Rozpis podle dne v týdnu (0 = neděle); `holiday` jen když má OSM vlastní údaj PH. */
export interface WeekHours { days: Span[][]; holiday: Span[] | null }

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], DAY_MIN = 1440;
const TOKEN = /\s*(?:(Mo|Tu|We|Th|Fr|Sa|Su|PH)(?:\s?-\s?(Mo|Tu|We|Th|Fr|Sa|Su))?|(\d\d?):(\d\d)\s?-\s?(\d\d?):(\d\d)|(24\/7)|(off|closed)|(,))\s*/y;

/**
 * Podmnožina opening_hours, kterou pražské potraviny používají: dny, svátky PH, časy, off a 24/7. Pravidlo za
 * středníkem dřívější nahradí, za čárkou doplní. Cokoli jiného (třeba otevřený konec „14:00+“) = null.
 */
export function parseHours(text: string): WeekHours | null {
  const days: Span[][] = DAYS.map(() => []);
  let holiday: Span[] | null = null;
  for (const part of text.split(';')) {
    if (!part.trim()) continue;
    let picked: number[] = [], ph = false, timed = false, extra = false;
    const put = (span: Span | null): void => {
      const all = !picked.length && !ph;
      for (const d of all ? DAYS.keys() : picked) {
        if (!timed && !extra) days[d] = [];
        if (span) days[d].push(span);
      }
      if (ph) {
        if (!holiday || (!timed && !extra)) holiday = [];
        if (span) holiday.push(span);
      }
      timed = true;
    };
    for (TOKEN.lastIndex = 0; TOKEN.lastIndex < part.length;) {
      const m = TOKEN.exec(part);
      if (!m) return null;
      const [, from, to, h1, m1, h2, m2, always, off] = m;
      if (from) {
        if (timed) { picked = []; ph = false; timed = false; extra = true; } // další dny za čárkou
        if (from === 'PH') { if (to) return null; ph = true; }
        else for (let d = DAYS.indexOf(from), end = DAYS.indexOf(to ?? from); ; d = (d + 1) % 7) { picked.push(d); if (d === end) break; }
      } else if (h1) {
        const open = +h1 * 60 + +m1;
        let close = +h2 * 60 + +m2;
        if (open >= DAY_MIN || close > 2 * DAY_MIN || +m1 > 59 || +m2 > 59) return null;
        if (close === DAY_MIN - 1) close = DAY_MIN; // 23:59 se píše místo půlnoci
        if (close <= open) close += DAY_MIN;
        put([open, close]);
      } else if (always) put([0, DAY_MIN]);
      else if (off) put(null);
    }
    if (!timed) return null; // dny bez času
  }
  return { days, holiday };
}

const LOOKAHEAD = 15;

/** Stav podle rozpisu; `holidayBan` = zákaz podle § 1 zákona, `sundayHolidays` = o svátku bez údaje PH platí neděle. Zákaz údaj z OSM jen zpřísní, nikdy neprodlouží. */
export function weekStatus(week: WeekHours, holidayBan: boolean, day: OpeningDay, seconds: number, sundayHolidays = false): OpeningStatus {
  const first = Date.UTC(day.y, day.m - 1, day.d) / 1000, now = first + seconds, open: [number, number][] = [], banned: [number, number][] = [];
  for (let i = -1; i <= LOOKAHEAD; i++) {
    const start = first + i * DAY_SECONDS, date = new Date(start * 1000);
    const at = { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
    const spans = isCzechHoliday(at) && (week.holiday ?? (sundayHolidays ? week.days[0] : null)) || week.days[date.getUTCDay()];
    for (const [a, b] of spans) open.push([start + a * 60, start + b * 60]);
    const ban = holidayBan ? retailBanFrom(at) : null;
    if (ban !== null) banned.push([start + ban * 3600, start + DAY_SECONDS]);
  }
  let free = open;
  for (const [a, b] of banned) free = free.flatMap(([s, e]): [number, number][] =>
    e <= a || s >= b ? [[s, e]] : [[s, a] as [number, number], [b, e] as [number, number]].filter(([x, y]) => y > x));
  free.sort((a, b) => a[0] - b[0]);
  let current: [number, number] | null = null;
  for (const [s, e] of free) {
    if (current && s <= current[1]) { current[1] = Math.max(current[1], e); continue; }
    if (current && current[1] > now) break;
    current = [s, e];
  }
  const reason = banned.some(([a, b]) => now >= a && now < b) ? 'retailHoliday' : 'outsideHours';
  if (!current || current[1] <= now) return { open: false, reason, nextOpen: null };
  if (current[0] > now) return { open: false, reason, nextOpen: current[0] };
  return { open: true, closesAt: current[1] >= first + LOOKAHEAD * DAY_SECONDS ? null : current[1] };
}

export interface ShopStatus {
  status: OpeningStatus;
  /** údaj z OSM chybí nebo se nedá přečíst */ estimated: boolean;
  /** Otevřeno je (nebo příště bude) ve svátek jen podle odhadu: v OSM chybí údaj PH, skutečná provozovna může mít zavřeno. */ holidayGuess?: true;
}
const holidayAt = (seconds: number): boolean => {
  const date = new Date(seconds * 1000);
  return isCzechHoliday({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() });
};
/** Rozhoduje den návštěvy, u zavřených dveří den příštího otevření. */
const onHoliday = (status: OpeningStatus, day: OpeningDay): boolean => status.open ? isCzechHoliday(day) : status.nextOpen !== null && holidayAt(status.nextOpen);
const parsed = new Map<string, WeekHours | null>();

/** Dveře i mapa: provozovna podle OSM, jinak obecný odhad pro `type`; velká prodejna bez údaje dodrží aspoň zákaz. */
export function groceryStatus(shop: Grocery | undefined, day: OpeningDay, seconds: number, type = 'shop'): ShopStatus {
  const text = shop?.hours;
  if (text && !parsed.has(text)) parsed.set(text, parseHours(text));
  const week = text ? parsed.get(text) : null;
  const status = week ? weekStatus(week, shop!.holidayBan, day, seconds, shop!.sundayHolidays) : openingStatus(type, day, seconds, shop?.holidayBan ? Infinity : undefined);
  // Nonstop provoz platí i o svátcích; potraviny (bez `sundayHolidays`) mají svátky dané zákonem.
  const guess = week ? !!shop!.sundayHolidays && !week.holiday && text !== '24/7' : true;
  return { status, estimated: !week, ...(guess && onHoliday(status, day) && { holidayGuess: true as const }) };
}
