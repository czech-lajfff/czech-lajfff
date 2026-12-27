// Jízdní řád a plavba převozníka bez závislosti na scéně.
import type { TransitRoute, TransitVariant } from '../data/types';
import { boatDrift } from '../city/wind';
import { inSeason, isWeekendOrHoliday, routeHours, routeSeason, stopScore } from './schedule';

export type Point = { x: number; z: number };
/** Světlost trupu včetně houpání pro pevnou trasu i ruční řízení. */
export const FERRY_CLEARANCE = 3.3;
export const DOCK_RADIUS = 6;
export const DOCK_SPEED = 0.65;
export const SERVICE_SECONDS = 6;
export const BOOK_LATE = 30;
export const MAX_LATE = 300;
// Střed zveřejněného rozmezí 32–40 tis. Kč hrubého za plný úvazek, 40 h týdně.
// https://www.jenprace.cz/nabidka/r42vat/prevoznik-kapitan
export const HOURLY_GROSS = 36_000 * 12 / (52 * 40);

const DAY = 86400;
const range = (first: number, last: number, step: number) =>
  Array.from({ length: Math.max(0, Math.floor((last - first) / step) + 1) }, (_, i) => first + step * i);

export interface FerryTimes { deps: readonly number[]; offsets: readonly number[] }

/** Odjezdy z první zastávky a minutáž všech zastávek. Pracovní P1/P2 mají časy přímo z GTFS. */
export function ferryTimes(r: TransitRoute, v: TransitVariant, date: Date): FerryTimes | null {
  if (r.mode !== 'ferry' || v.stops.length < 2) return null;
  const year = date.getFullYear();
  const season = routeSeason(r, year);
  if (!inSeason(season, date)) return null;
  if (r.short === 'P5' && r.synthetic && v.stops.length === 3) {
    // Linkový rozpis P5: poslední dvojice v 19:00/19:03, 20:00/20:03 jen
    // 21. 3.–27. 9., 21:00/21:03 jen 30. 4.–29. 8. Pro další roky hodiny modelujeme.
    const md = (date.getMonth() + 1) * 100 + date.getDate();
    const end = year === 2026 ? (md >= 430 && md <= 829 ? 21 : md <= 927 ? 20 : 19) * 3600
      : (routeHours(r, date)?.[1] ?? 19 * 3600);
    const shift = v.dir ? 180 : 0;
    return { deps: range(8 * 3600 + shift, end + shift, 1200), offsets: v.dir ? [0, 60, 120] : [0, 60, 180] };
  }
  const weekend = isWeekendOrHoliday(date);
  const offsets = v.stops.map((s, i) => s.t ?? (i === 0 ? 0 : NaN));
  if (offsets.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= offsets[i - 1]))) return null;
  const deps = v.deps;
  if (weekend && r.short === 'P1') {
    // PID 15. 12. 2023: první pár 6:46/6:50, pak takt 30 min.
    const end = date.getMonth() === 11 && date.getDate() === 24 ? 18 * 3600 : 20 * 3600;
    return { deps: v.dir ? [24360, ...range(24960, end - 240, 1800)] : [24600, ...range(25200, end, 1800)], offsets };
  }
  if (weekend && r.short === 'P2') {
    // PID 21. 3. 2026: z Podhoří od 6:30, v opačném směru od 6:28.
    // Na Štědrý den končí přívozy poslední plavbou v 18:00.
    const end = date.getMonth() === 11 && date.getDate() === 24 ? 18 * 3600 : 22 * 3600;
    return { deps: v.dir ? range(23400, end, 900) : range(23280, end - 120, 900), offsets };
  }
  return deps?.length ? { deps, offsets } : null;
}

/**
 * Nejbližší odjezdy z přístaviště podle rozpisu pro daný den (víkend, svátek, sezóna P5).
 * Výchozí GTFS odjezdy v `v.deps` jsou jen pracovní den služby; pro tabuli použij `ferryTimes`.
 * Časy se nekrátí modulo 24 h: dnešní rozpis může mít odjezd z mezilehlé zastávky po půlnoci
 * (např. 24:05) a po půlnoci doznívá i rozpis předchozího provozního dne; zítřejší odjezdy
 * se čtou z rozpisu následujícího kalendářního dne.
 */
export function ferryDepartures(route: TransitRoute, pier: string, date: Date, now: number, limit = 3): number[] {
  const deps: number[] = [];
  for (const offsetDays of [-1, 0, 1]) {
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays, 12);
    const base = offsetDays * DAY;
    for (const v of route.variants) {
      const i = v.stops.findIndex(s => s.name === pier);
      if (i < 0 || i === v.stops.length - 1) continue;
      const times = ferryTimes(route, v, day);
      if (!times) continue;
      const offset = times.offsets[i] ?? 0;
      for (const dep of times.deps) {
        const at = base + dep + offset;
        if (at >= now && at < 2 * DAY) deps.push(at);
      }
    }
  }
  return [...new Set(deps)].sort((a, b) => a - b).slice(0, limit);
}

/** Nedoplňujeme spoje zítřka. Krátce po odjezdu lze ještě začít, ale s běžným zpožděním. */
export function ferryDeparture(times: FerryTimes, from: number, now: number): number | undefined {
  if (from < 0 || from >= times.offsets.length - 1) return;
  return times.deps.find(dep => dep + times.offsets[from] >= now - BOOK_LATE);
}

export const canDock = (distance: number, speed: number) =>
  distance <= DOCK_RADIUS && Math.abs(speed) <= DOCK_SPEED;

/** Zablokuje břeh i změnu úseku hladiny; v suché buňce má levelAt hodnotu nula, ne hladinu. */
export function navigable(water: boolean, currentLevel: number, nextLevel: number): boolean {
  return water && Math.abs(nextLevel - currentLevel) <= 0.3;
}

export function helm(speed: number, heading: number, throttle: number, steer: number, brake: boolean,
  wind: { x: number; z: number; speed: number }, dt: number) {
  const next = brake ? speed * Math.exp(-3 * dt)
    : throttle ? Math.min(6.5, Math.max(-1.6, speed + throttle * (throttle < 0 && speed > 0 ? 1.1 : 0.75) * dt))
    : speed * Math.exp(-0.25 * dt);
  const yaw = heading + steer * Math.min(0.7, 0.27 + Math.abs(next) * 0.14) * Math.sign(next || 1) * dt;
  const d = boatDrift(wind.speed);
  const vx = Math.sin(yaw) * next + wind.x * d, vz = Math.cos(yaw) * next + wind.z * d;
  return { speed: next, heading: yaw, dx: vx * dt, dz: vz * dt, speedOverGround: Math.hypot(vx, vz) };
}

/**
 * Sezónní syntetická P5 v obou formátech dat má čtyři body. Její přímý
 * úsek pod železničním mostem protíná pilíře souběžných mostovek. Vlož
 * společnou plavební osu pro běžný provoz i hráčovo navádění.
 */
export function ferryShape(route: TransitRoute, variant: TransitVariant): number[] {
  const shape = variant.shape;
  if (route.id !== 'F-P5' || !route.synthetic || shape.length !== 8) return shape;
  // Dva prostřední body vedou osmimetrový trup s rezervou kolem východního pilíře na Výtoni.
  const passage = [[-528, 2290], [-535, 2276], [-537, 2272], [-532, 2264]];
  const i = variant.dir === 0 ? 6 : 2;
  if (variant.dir === 1) passage.reverse();
  return [...shape.slice(0, i), ...passage.flat(), ...shape.slice(i)];
}

/** Překrývající se kruhy přes střed, příď a záď osmimetrového herního trupu. */
export function ferryHullBlocked(x: number, z: number, heading: number,
  blocked: (x: number, z: number, radius: number) => boolean): boolean {
  const dx = Math.sin(heading), dz = Math.cos(heading);
  return blocked(x, z, 1.6) || blocked(x + dx * 2.7, z + dz * 2.7, 1.6)
    || blocked(x - dx * 2.7, z - dz * 2.7, 1.8);
}

export const ferryScore = (stops: readonly number[], rough: number): number => stops.length
  ? Math.max(0, Math.round(stops.reduce((a, b) => a + b, 0) / stops.length - 10 * rough)) : 0;
export const dockScore = stopScore;

// Výplata jen za dokončený spoj, nejvýš z plánované jízdní doby. Čekání a záměrné zdržení mzdu nenavyšuje.
export const ferryPay = (done: boolean, scheduledSeconds: number, sailedSeconds: number): number =>
  done ? Math.max(0, Math.round(HOURLY_GROSS * Math.min(scheduledSeconds, sailedSeconds) / 3600)) : 0;
