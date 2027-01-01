// Čistá logika provozu MHD: sezóny přívozů, denní a noční provoz, výběr linek, jízdní řád řidiče tramvaje.
// Bez závislosti na three.js (unit testy v tests/unit/transit.test.ts).
import type { TransitData, TransitRoute, TransitSeason, TransitVariant } from '../data/types';
import { publicHoliday } from '../attractions/calendar';
import { dayServiceBounds, holidayMetroEvery, holidayNightBus, holidayNightBuses, holidayNightEvery, holidayNightTrams } from './holidayService';
import { t, getLanguage, fmtDate as fmtDateI18n } from '../i18n';

const DAY = 86400;

/** noční provoz PID: cca 0:00–4:30 (https://pid.cz/informace-k-cestovani/nocni-doprava-pid/) */
export const NIGHT_FROM = 0;
export const NIGHT_TO = 4.5 * 3600;
/** záložní provoz metra, když data nemají span (cca 4:45–24:00) */
export const METRO_FALLBACK: [number, number] = [4.75 * 3600, 24 * 3600];
/** centrální přestupní zastávka nočních tramvají */
export const NIGHT_HUB = 'Lazarská';

export function isNightPeriod(sec: number): boolean {
  const t = ((sec % DAY) + DAY) % DAY;
  return t >= NIGHT_FROM && t < NIGHT_TO;
}

export function isNightRoute(r: Pick<TransitRoute, 'night' | 'short' | 'mode'>): boolean {
  if (r.night !== undefined) return r.night;
  return (r.mode === 'tram' && /^9\d$/.test(r.short)) || (r.mode === 'bus' && /^9\d\d$/.test(r.short));
}

/** Noční tramvaje PID 91–99 v noci z pátku na sobotu a ze soboty na neděli po 20 min. */
export const NIGHT_TRAM_WEEKEND_HEADWAY = 20 * 60;
/** Hranice provozního dne pro noční linky; po půlnoci do 5:00 patří spoj předchozímu dni. */
export const NIGHT_SERVICE_DAY_CUTOFF = 5 * 3600;

/** Datum provozního dne noční linky: čas po půlnoci do 5:00 patří předchozímu kalendářnímu dni. */
export function serviceDayDate(date: Date, sec: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  if (sec < NIGHT_SERVICE_DAY_CUTOFF) d.setDate(d.getDate() - 1);
  return d;
}

/** Noc z pátku na sobotu nebo ze soboty na neděli (rozhoduje provozní den, ne kalendářní po půlnoci). */
export function isWeekendNight(date: Date, sec: number): boolean {
  const wd = serviceDayDate(date, sec).getDay();
  return wd === 5 || wd === 6;
}

/**
 * Odjezdy nočních tramvají pro provozní den: běžně 30minutový takt z dat,
 * o víkendu a v pátek v noci 20minutový. Sváteční noci jsou v holidayService.ts.
 */
export function nightTramDepartures(deps: readonly number[], date: Date, sec: number): readonly number[] {
  if (!deps.length) return deps;
  const holiday = holidayNightTrams(date, sec);
  if (holiday) return holiday.departures;
  if (!isWeekendNight(date, sec)) return deps;
  const unique = [...new Set(deps)].sort((a, b) => a - b);
  if (unique.length < 2) return unique;
  const first = unique[0], last = unique[unique.length - 1];
  const steps = Math.floor((last - first) / NIGHT_TRAM_WEEKEND_HEADWAY);
  return Array.from({ length: steps + 1 }, (_, i) => first + i * NIGHT_TRAM_WEEKEND_HEADWAY);
}

/** je čas (s od půlnoci) v intervalu dne služby [a, b], který může přesahovat půlnoc (b > 86 400)? */
export function inSpan(sec: number, a: number, b: number): boolean {
  const t = ((sec % DAY) + DAY) % DAY;
  return (t >= a && t <= b) || (t + DAY >= a && t + DAY <= b);
}

/** jezdí varianta v daný čas? Konec rozšířený o jízdní dobu (poslední spoj ještě dojíždí). */
export function variantActive(v: Pick<TransitVariant, 'span' | 'runSec'>, sec: number): boolean | null {
  if (!v.span) return null;
  return inSpan(sec, v.span[0], v.span[1] + Math.max(0, v.runSec));
}

const mmdd = (d: Date) => (d.getMonth() + 1) * 100 + d.getDate();
const parseMmdd = (s: string) => { const [m, d] = s.split('-').map(Number); return m * 100 + d; };

/** je datum v sezóně (MM-DD od–do včetně, i přes přelom roku)? bez sezóny = celoročně */
export function inSeason(season: TransitSeason | undefined, date: Date): boolean {
  if (!season) return true;
  const t = mmdd(date), a = parseMmdd(season.from), b = parseMmdd(season.to);
  return a <= b ? t >= a && t <= b : t >= a || t <= b;
}

/** Sezóna linky v daném roce; P5 má podle PID v roce 2027 sezónu 20. 3. – 31. 10. */
export function routeSeason(r: Pick<TransitRoute, 'short' | 'season'>, year: number): TransitSeason | undefined {
  return r.short === 'P5' && year === 2027 ? { from: '03-20', to: '10-31' } : r.season;
}

/** MM-DD → cs „21. 3.“, en „21 Mar“ */
const fmtDate = (s: string) => { const [m, d] = s.split('-').map(Number); return getLanguage() === 'cs' ? `${d}. ${m}.` : fmtDateI18n(new Date(2001, m - 1, d), { day: 'numeric', month: 'short' }); };
export const fmtTime = (sec: number) => {
  const t = ((Math.round(sec / 60) * 60) % DAY + DAY) % DAY;
  return `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
};

export interface ServiceStatus {
  running: boolean;
  /** důvod, proč nejezdí (v jazyce rozhraní, pro hlášení na zastávce) */
  reason?: string;
  /** provozní doba dnes (s od půlnoci) */
  hours?: [number, number];
}

/** sobota, neděle nebo český státní svátek – PID o svátcích jede víkendový řád */
export function isWeekendOrHoliday(date: Date): boolean {
  const wd = date.getDay();
  return wd === 0 || wd === 6 || publicHoliday({ y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() });
}

/** provozní doba linky v daný den (víkend či svátek podle data, konec podle denního světla) */
export function routeHours(r: TransitRoute, date: Date): [number, number] | null {
  if (!r.hours) return null;
  const weekend = isWeekendOrHoliday(date);
  const [a, b] = weekend ? r.hours.weekend : r.hours.weekday;
  let end = r.hours.endByMonth?.[date.getMonth()] ?? b;
  // PID: na Štědrý den končí přívozy poslední plavbou v 18:00.
  if (r.mode === 'ferry' && date.getMonth() === 11 && date.getDate() === 24) end = Math.min(end, 18 * 3600);
  return [a, end];
}

/** stav linky (hlavně přívozy): sezóna, provozní doba, jinak span z jízdního řádu */
export function routeStatus(r: TransitRoute, date: Date, sec: number): ServiceStatus {
  const season = routeSeason(r, date.getFullYear());
  if (!inSeason(season, date)) {
    return { running: false, reason: t('transit.status.offSeason', { line: r.short, from: fmtDate(season!.from), to: fmtDate(season!.to) }) };
  }
  const h = routeHours(r, date);
  if (h) {
    const running = inSpan(sec, h[0], h[1]);
    return running ? { running, hours: h } : { running, hours: h, reason: t('transit.status.hoursToday', { line: r.short, from: fmtTime(h[0]), to: fmtTime(h[1]) }) };
  }
  const spans = r.variants.map((v) => variantActive(v, sec));
  if (spans.every((x) => x === null)) return { running: true };
  const running = spans.some((x) => x === true);
  if (running) return { running };
  const night = isNightRoute(r);
  return { running, reason: night ? t('transit.status.nightOnly', { line: r.short }) : t(isNightPeriod(sec) ? 'transit.status.notNowNight' : 'transit.status.notNow', { line: r.short }) };
}

/** Noční autobusy: sváteční noci z holidayService.ts, jinak jízdní řád. */
export function nightBusActive(v: Pick<TransitVariant, 'span' | 'runSec'>, date: Date, sec: number): boolean | null {
  return holidayNightBus(date, sec) ?? variantActive(v, sec);
}

/** 31. 12. 2026 je metro prodloužené přibližně do 2:30 dne 1. 1. 2027 (PID). */
const NEW_YEAR_METRO_LAST = DAY + 2.5 * 3600;
export function isNewYearMetroDay(date?: Date): boolean {
  return !!date && date.getFullYear() === 2027 && date.getMonth() === 0 && date.getDate() === 1;
}

/** jezdí metro? podle spanů variant metra, jinak 4:45–24:00 */
export function metroOpen(data: Pick<TransitData, 'routes'>, sec: number, date?: Date): { open: boolean; first: number; last: number } {
  let first = Infinity, last = -Infinity;
  for (const r of data.routes) if (r.mode === 'metro') for (const v of r.variants) if (v.span) {
    first = Math.min(first, v.span[0]);
    last = Math.max(last, v.span[1] + v.runSec);
  }
  if (!Number.isFinite(first)) [first, last] = METRO_FALLBACK;
  if (isNewYearMetroDay(date)) last = Math.max(last, NEW_YEAR_METRO_LAST);
  return { open: inSpan(sec, first, last), first, last };
}

/** nejbližší odjezdy (s od půlnoci, i přes půlnoc) z odjezdů dne služby */
export function nextDepartures(deps: readonly number[], sec: number, n: number, offset = 0): number[] {
  const t = ((sec % DAY) + DAY) % DAY;
  const all = deps.map((d) => ((d + offset) % DAY + DAY) % DAY).sort((a, b) => a - b);
  const out: number[] = [];
  for (const d of all) if (d >= t && out.length < n) out.push(d);
  for (const d of all) if (out.length < n && d < t) out.push(d + DAY);
  return out;
}

/** čekací doba do odjezdu v sekundách (odjezd může být zítra) */
export const waitFor = (dep: number, sec: number) => {
  const t = ((sec % DAY) + DAY) % DAY;
  return dep >= t ? dep - t : dep + DAY - t;
};

export interface StopCall { running: boolean; /** první a poslední odjezd ze zastávky (s od půlnoci dne služby) */ first?: number; last?: number; /** interval (s) */ every: number }

type Line = Pick<TransitRoute, 'short' | 'mode' | 'night'>;

const isHolidayNightTram = (r: Line, date: Date, sec: number): boolean =>
  r.mode === 'tram' && isNightRoute(r) && holidayNightEvery(date, sec) !== null;

const isDaySurface = (r: Line): boolean =>
  (r.mode === 'tram' || r.mode === 'bus' || r.mode === 'trolleybus') && !isNightRoute(r);

/**
 * Provozní doba linky v daný den (první a poslední odjezd z výchozí zastávky, s od půlnoci dne služby).
 * Jediné místo, odkud ji berou tabule, vozidla i plánovač.
 */
export function serviceSpan(r: Line, v: Pick<TransitVariant, 'span'>, date: Date, sec: number): readonly [number, number] | null {
  if (isHolidayNightTram(r, date, sec)) {
    const night = holidayNightTrams(date, sec)!;
    return [night.first, night.last];
  }
  if (r.mode === 'bus' && isNightRoute(r)) {
    const night = holidayNightBuses(date, sec);
    if (night) return [night.first, night.last];
  }
  if (!v.span || !isDaySurface(r)) return v.span ?? null;
  // po půlnoci dojíždí ještě včerejší den služby
  const t = ((sec % DAY) + DAY) % DAY, late = t < NIGHT_SERVICE_DAY_CUTOFF;
  return dayServiceBounds(late ? serviceDayDate(date, t) : date, late ? t + DAY : t, v.span[0], v.span[1]);
}

/**
 * Jsou vozy linky v provozu (poslední spoj ještě dojíždí)? Sezónní linky, přívozy a noční autobusy mají vlastní pravidla,
 * stará data bez spanu jedou 5:00–1:00.
 */
export function lineRunning(r: TransitRoute, v: Pick<TransitVariant, 'span' | 'runSec'>, date: Date, sec: number, hour: number): boolean {
  if (r.season || r.hours) return routeStatus(r, date, sec).running;
  if (isHolidayNightTram(r, date, sec)) return true;
  if (r.mode === 'bus' && isNightRoute(r)) return nightBusActive(v, date, sec) ?? (hour >= 5 || hour < 1);
  const span = serviceSpan(r, v, date, sec);
  return span ? inSpan(sec, span[0], span[1] + Math.max(0, v.runSec)) : hour >= 5 || hour < 1;
}

/** Jede ještě linka ze zastávky `i`? Poslední spoj ji míjí dřív, než dojede na konečnou. */
export function stopCall(r: Line, v: Pick<TransitVariant, 'span' | 'stops' | 'headwaySec'>, i: number, date: Date, sec: number): StopCall {
  const off = v.stops[i].t ?? 0, span = serviceSpan(r, v, date, sec);
  const every = isHolidayNightTram(r, date, sec) ? holidayNightEvery(date, sec)! : v.headwaySec;
  const bus = r.mode === 'bus' && isNightRoute(r) ? holidayNightBus(date, sec) : null;
  if (!span) return { running: bus ?? true, every };
  const first = span[0] + off, last = span[1] + off;
  return { running: bus ?? inSpan(sec, first, last), first, last, every };
}

/** Nejbližší první spoj, když ze zastávky už nic nejede: čas a jestli je to až po půlnoci (dnes už tedy nic). */
export function firstCall(calls: readonly StopCall[], sec: number): { time: number; tomorrow: boolean } | null {
  let best: number | null = null;
  for (const c of calls) if (c.first !== undefined) { const w = waitFor(c.first % DAY, sec); if (best === null || w < best) best = w; }
  if (best === null) return null;
  const now = ((sec % DAY) + DAY) % DAY;
  return { time: (now + best) % DAY, tomorrow: now + best >= DAY };
}

/** linky pro řidiče tramvaje: denní, aspoň 6 zastávek a 2,5 km ve výřezu; preferované pořadí, pak podle délky */
export const DRIVER_PREFERRED = ['22', '17', '9', '2', '14', '18'];
export function driverLines<T extends { route: Pick<TransitRoute, 'short' | 'mode' | 'night'>; variant: Pick<TransitVariant, 'stops' | 'length' | 'dir'> }>(lines: readonly T[], max = 6): T[] {
  const ok = lines.filter((l) => l.route.mode === 'tram' && !isNightRoute(l.route as TransitRoute) && l.variant.stops.length >= 6 && l.variant.length >= 2500);
  const rank = (l: T) => { const i = DRIVER_PREFERRED.indexOf(l.route.short); return i < 0 ? 100 : i; };
  ok.sort((a, b) => rank(a) - rank(b) || b.variant.stops.length - a.variant.stops.length || a.variant.dir - b.variant.dir);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const l of ok) {
    if (seen.has(l.route.short)) continue;
    seen.add(l.route.short);
    out.push(l);
    if (out.length >= max) break;
  }
  return out;
}

// ---------- řidič tramvaje ----------
/** povolená rychlost v m/s podle poloměru oblouku (m); výhybka 15 km/h */
export function curveLimit(radius: number): number {
  const kmh = radius < 30 ? 15 : radius < 60 ? 20 : radius < 120 ? 30 : radius < 250 ? 40 : 50;
  return kmh / 3.6;
}
export const SWITCH_LIMIT = 15 / 3.6;

/** poloměr oblouku ze tří bodů (m); přímka = Infinity */
export function radius3(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number {
  const a = Math.hypot(bx - cx, bz - cz), b = Math.hypot(ax - cx, az - cz), c = Math.hypot(ax - bx, az - bz);
  const cross = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
  if (cross < 1e-6) return Infinity;
  return (a * b * c) / (2 * cross);
}

/** plánovaný jízdní řád hry: příjezd do zastávky i (s od výjezdu), průměr 7,5 m/s + 12 s pobyt */
export const DRIVER_AVG_SPEED = 7.5;
export const DRIVER_DWELL = 12;
export function driverTimetable(stopS: readonly number[], startIdx = 0): number[] {
  const out: number[] = [];
  let t = 0;
  for (let i = startIdx; i < stopS.length; i++) {
    if (i > startIdx) t += (stopS[i] - stopS[i - 1]) / DRIVER_AVG_SPEED + DRIVER_DWELL;
    out.push(Math.round(t));
  }
  return out;
}

/** body za přesnost zastavení: zpoždění/náskok v s (do ±10 s plných 100, nad 60 s nula), vzdálenost od značky v m */
export function stopScore(delaySec: number, offsetM: number): number {
  const d = Math.abs(delaySec);
  const time = d <= 10 ? 100 : d >= 60 ? 0 : Math.round(100 * (1 - (d - 10) / 50));
  // náskok se trestá víc (ujet cestujícím je horší než zpoždění)
  const early = delaySec < -10 ? 0.6 : 1;
  const pos = Math.abs(offsetM) <= 2 ? 1 : Math.abs(offsetM) >= 8 ? 0.5 : 1 - (Math.abs(offsetM) - 2) / 12;
  return Math.round(time * early * pos);
}

/** výplata za směnu (Kč): základ + podle průměrného skóre a počtu obsloužených zastávek, pokuty odečteny */
export function driverPay(stops: number, avgScore: number, penalties: number): number {
  if (stops <= 0) return 0;
  return Math.max(0, Math.round(50 + stops * (15 + 0.35 * avgScore) - penalties));
}
