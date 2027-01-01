// Sváteční provoz PID pro konkrétní dny jako data. Čtou ho tabule, vozidla i plánovač přes schedule.ts, aby se nerozešly.
// Zdroj (ověřeno 31. 12. 2026): https://pid.cz/vanocni-a-novorocni-provoz-pid/ (aktualizace 26. 12. 2026)
// a https://pid.cz/zmena/vanocni-a-novorocni-provoz-pid-238337-9/ (aktualizace 29. 12. 2026).

const DAY = 86400;
const H = 3600;

/** okamžik jako sekundy od 1. 1. 1970 v místním kalendáři (bez časových pásem) */
export const moment = (date: Date, sec: number) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 1000 + sec;
const on = (y: number, m: number, d: number, sec: number) => Date.UTC(y, m - 1, d) / 1000 + sec;

interface Span { from: number; to: number }

/** denní tramvaje, autobusy a trolejbusy: od `from` do `to` z konečné nevyjíždějí */
const DAY_SERVICE_OFF: readonly Span[] = [
  { from: on(2026, 12, 24, 18 * H), to: on(2026, 12, 25, 7 * H) },
  { from: on(2026, 12, 31, 22 * H), to: on(2027, 1, 1, 7 * H) },
];

/**
 * Noční tramvaje mimo běžný noční provoz. PID o Štědrém dnu píše jen „v pravidelných intervalech“ (hra jede po 20 min),
 * o Silvestru po 15 min asi do 3:30 a po 20 min asi do 7:00.
 */
const NIGHT_TRAMS: readonly (Span & { every: readonly (readonly [until: number, seconds: number])[] })[] = [
  { from: on(2026, 12, 24, 18 * H), to: on(2026, 12, 25, 7 * H), every: [[Infinity, 20 * 60]] },
  { from: on(2026, 12, 31, 22 * H), to: on(2027, 1, 1, 7 * H), every: [[on(2027, 1, 1, 3.5 * H), 15 * 60], [Infinity, 20 * 60]] },
];

/** noční autobusy mimo běžný noční provoz (o Silvestru až po konci metra, asi od 2:30) */
const NIGHT_BUSES: readonly Span[] = [
  { from: on(2026, 12, 24, 18 * H), to: on(2026, 12, 25, 7 * H) },
  { from: on(2027, 1, 1, 2.5 * H), to: on(2027, 1, 1, 7 * H) },
];
/** noční autobusy nejezdí, i když by podle jízdního řádu jely */
const NIGHT_BUSES_OFF: readonly Span[] = [{ from: on(2027, 1, 1, 0), to: on(2027, 1, 1, 2.5 * H) }];

/** metro: interval mimo běžný jízdní řád; `end` = provoz v `to` končí, poslední vlak musí do té doby dojet */
const METRO_EVERY: readonly (Span & { every: number; end?: boolean })[] = [
  { from: on(2026, 12, 24, 18 * H), to: on(2026, 12, 25, 0), every: 20 * 60 },
  { from: on(2027, 1, 1, 0), to: on(2027, 1, 1, 2.5 * H), every: 10 * 60, end: true },
];

const covering = <T extends Span>(list: readonly T[], at: number): T | undefined => list.find((s) => at >= s.from && at < s.to);

/** Smí v okamžiku `sec` dne `date` vyjet z konečné denní spoj? Poslední spoj ještě vyjede přesně na začátku výluky. */
export function dayDepartureAllowed(date: Date, sec: number): boolean {
  const at = moment(date, sec);
  return !DAY_SERVICE_OFF.some((s) => at > s.from && at < s.to);
}

/** Meze dne pro denní spoj (s od půlnoci): po sváteční noci začíná až po jejím konci, večer končí jejím začátkem. */
export function dayServiceBounds(date: Date, sec: number, first: number, last: number): [number, number] {
  const today = moment(date, 0);
  for (const s of DAY_SERVICE_OFF) {
    if (s.to > today && s.to <= today + DAY) first = Math.max(first, s.to - today);
    if (s.from > today && s.from <= today + DAY) {
      last = Math.min(last, s.from - today);
      // večer po konci provozu ukazuje tabule první ranní spoj zítřka
      if (moment(date, sec) > s.from) first = s.to - today - DAY;
    }
  }
  return [first, last];
}

/** Meze úseku v sekundách dne, od kterého se odjezdy počítají (po půlnoci patří noc včerejšímu večeru). */
function frame({ from, to }: Span, date: Date): { first: number; last: number; shift: number } {
  const today = moment(date, 0), base = from - (from % DAY), shift = base < today ? base : today;
  return { first: from - shift, last: to - shift, shift };
}

/** Sváteční noc autobusů, která platí teď; meze v sekundách dne `date`. */
export function holidayNightBuses(date: Date, sec: number): { first: number; last: number } | null {
  const night = covering(NIGHT_BUSES, moment(date, sec));
  return night ? frame(night, date) : null;
}

/**
 * Odjezdy metra ze dne služby `date` se svátečním intervalem v mezích svátečního úseku. Končí-li tam provoz, poslední vlak
 * vyjíždí o dobu jízdy `runSec` dřív (stejně jako v plánovači metra).
 */
export function holidayMetroDepartures(deps: readonly number[], date: Date, runSec: number): readonly number[] {
  const today = moment(date, 0);
  for (const { from, to, every, end } of METRO_EVERY) {
    const a = from - today, b = to - today;
    if (a < 0 || a > DAY) continue;
    const out = deps.filter((d) => d < a || d > b), last = end ? b - runSec : b;
    for (let d = a; d < last; d += every) out.push(d);
    out.push(last);
    return out.sort((x, y) => x - y);
  }
  return deps;
}

/** Sváteční noc tramvají, která platí teď nebo dnes večer teprve začne; meze v sekundách dne `date`. */
export function holidayNightTrams(date: Date, sec: number): { first: number; last: number; departures: number[] } | null {
  const at = moment(date, sec), night = covering(NIGHT_TRAMS, at);
  if (!night) return null;
  const { first, last, shift } = frame(night, date), departures: number[] = [];
  for (let t = night.from; t <= night.to; t += night.every.find(([until]) => t < until)![1]) departures.push(t - shift);
  return { first, last, departures };
}

/** Interval nočních tramvají ve sváteční noci, jinak null. */
export function holidayNightEvery(date: Date, sec: number): number | null {
  const at = moment(date, sec), night = covering(NIGHT_TRAMS, at);
  return night ? night.every.find(([until]) => at < until)![1] : null;
}

/** Noční autobusy: true jezdí mimo svůj řád, false nejezdí, null platí jízdní řád. */
export function holidayNightBus(date: Date, sec: number): boolean | null {
  const at = moment(date, sec);
  return covering(NIGHT_BUSES_OFF, at) ? false : covering(NIGHT_BUSES, at) ? true : null;
}

export function holidayMetroEvery(date: Date | undefined, sec: number): number | null {
  return date ? covering(METRO_EVERY, moment(date, sec))?.every ?? null : null;
}
