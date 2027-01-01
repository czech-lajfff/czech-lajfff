// Cesta postavy bez načteného světa (#259): pěšky po silničním grafu nebo MHD podle intervalů v transit.json.
// Čistá logika; stejný výpočet používá dopočet za nepřítomnost i sledování naživo.
import { pragueClock } from '../core/GameTime';
import type { TransitData, TransitMode, TransitStop, TransitVariant } from '../data/types';
import { holidayMetroDepartures, holidayNightBuses } from '../transit/holidayService';
import { inSeason, isNightRoute, nightBusActive, nightTramDepartures, routeSeason, serviceSpan } from '../transit/schedule';

export interface Spot { x: number; z: number }
export interface WalkPath { meters: number; /** [x, z, …] */ points: number[] }
/** Pěší trasa po síti; null = cíl po síti dosáhnout nejde. */
export type Walk = (from: Spot, to: Spot) => WalkPath | null;

export interface WalkLeg { mode: 'walk'; ms: number; meters: number; points: number[] }
export interface RideLeg {
  mode: Exclude<TransitMode, 'ferry' | 'funicular'>;
  /** doba ve voze */ ms: number;
  /** čekání na zastávce před odjezdem */ waitMs: number;
  line: string; from: string; to: string;
  route: string; dir: 0 | 1; fromStop: string; toStop: string;
  points: number[];
}
export type TripLeg = WalkLeg | RideLeg;
export interface Trip { ms: number; /** ušlé metry */ meters: number; rides: number; legs: TripLeg[] }

export const WALK_SPEED = 1.4;
/** Chůze k zastávce se neměří po síti: vzdušnou čarou krát zajížďka městskou zástavbou. */
const DETOUR = 1.3;
const STOP_REACH = 650, CHANGE_REACH = 200, CHANGE_SECONDS = 60;
/** Cesta mezi ulicí a nástupištěm metra. */
const METRO_ACCESS = 120;
const MAX_WAIT = 45 * 60, DAY = 86_400;
const RIDES: ReadonlySet<TransitMode> = new Set<TransitMode>(['tram', 'metro', 'bus', 'trolleybus', 'rail']);

const walkSeconds = (d: number) => d * DETOUR / WALK_SPEED;
const dist = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

interface Line { route: TransitData['routes'][number]; variant: TransitVariant; night: boolean }
interface Access { line: Line; i: number; seconds: number }

function departures(v: Pick<TransitVariant, 'deps' | 'headwaySec'>, span: readonly [number, number] | null | undefined): readonly number[] {
  if (v.deps?.length) return v.deps;
  if (!span || !(v.headwaySec > 0)) return [];
  const out: number[] = [];
  for (let d = span[0]; d <= span[1]; d += v.headwaySec) out.push(d);
  return out;
}

const localDate = (day: number) => { const d = new Date(day * 86_400_000); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12); };

/** Spoje MHD ve výřezu. Interval je z pracovního dne feedu, víkendové řídnutí spojů data nemají. */
export class TransitNet {
  private lines: Line[] = [];

  constructor(data: Pick<TransitData, 'routes'>) {
    for (const route of data.routes) {
      if (!RIDES.has(route.mode) || route.synthetic) continue;
      for (const variant of route.variants) {
        const deps = departures(variant, variant.span);
        if (deps.length && variant.stops.length > 1 && variant.stops.every((s) => s.t !== undefined))
          this.lines.push({ route, variant, night: isNightRoute(route) });
      }
    }
  }

  private near = new Map<string, Access[]>();
  private access(p: Spot): Access[] {
    const key = `${Math.round(p.x)} ${Math.round(p.z)}`;
    let out = this.near.get(key);
    if (!out) this.near.set(key, out = this.findAccess(p));
    return out;
  }
  private findAccess(p: Spot): Access[] {
    const out: Access[] = [];
    for (const line of this.lines) {
      let best = -1, bd = STOP_REACH;
      line.variant.stops.forEach((s, i) => { const d = dist(p, s); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) out.push({ line, i: best, seconds: walkSeconds(bd) + (line.route.mode === 'metro' ? METRO_ACCESS : 0) });
    }
    return out;
  }

  /** Nejbližší odjezd ze zastávky i v okamžiku ms nebo později. */
  private departure(line: Line, i: number, ms: number): number | null {
    const { day, seconds } = pragueClock(ms), offset = line.variant.stops[i].t!;
    let best = Infinity;
    // spoj po půlnoci patří ještě ke včerejšímu dni provozu
    for (const back of [1, 0]) {
      const from = seconds + back * DAY, date = localDate(day - back);
      if (!inSeason(routeSeason(line.route, date.getFullYear()), date)) continue;
      // sváteční noc tramvají se řídí okamžikem dotazu, meze denních linek dnem, kterému spoj patří
      const nightTram = line.night && line.route.mode === 'tram';
      const base = departures(line.variant, serviceSpan(line.route, line.variant, nightTram ? localDate(day) : date, nightTram ? seconds : DAY / 2));
      // o sváteční noci jezdí noční autobusy v intervalu po celou noc, ne jen v odjezdech z jízdního řádu
      const holidayBus = line.night && line.route.mode === 'bus' && holidayNightBuses(localDate(day), seconds);
      const deps = nightTram ? nightTramDepartures(base, localDate(day), seconds)
        : holidayBus ? departures({ headwaySec: line.variant.headwaySec }, [holidayBus.first, holidayBus.last])
        : line.route.mode === 'metro' ? holidayMetroDepartures(base, date, line.variant.runSec) : base;
      for (const d of deps) {
        const at = d + offset;
        if (at < from || at - from >= best) continue;
        if (line.night && line.route.mode !== 'tram' && nightBusActive(line.variant, localDate(day), seconds) === false) continue;
        best = at - from;
      }
    }
    return best <= MAX_WAIT ? ms + Math.round(best) * 1000 : null;
  }

  /** Nejrychlejší spojení nejvýš s jedním přestupem. */
  ride(from: Spot, to: Spot, startMs: number): Trip | null {
    const starts = this.access(from), ends = new Map(this.access(to).map((a) => [a.line, a]));
    if (!starts.length || !ends.size) return null;
    // zastávky linek, které jedou k cíli, v mřížce pro hledání přestupu
    const grid = new Map<string, { end: Access; k: number; stop: TransitStop }[]>();
    const cell = (n: number) => Math.floor(n / CHANGE_REACH);
    for (const end of ends.values()) end.line.variant.stops.forEach((stop, k) => {
      if (k >= end.i) return;
      const key = `${cell(stop.x)} ${cell(stop.z)}`, list = grid.get(key);
      if (list) list.push({ end, k, stop }); else grid.set(key, [{ end, k, stop }]);
    });
    let best = Infinity;
    let plan: { legs: { line: Line; i: number; j: number; atMs: number; reachMs: number }[]; endMs: number } | null = null;
    const secondsMs = (n: number) => Math.round(n) * 1000;
    for (const start of starts) {
      const { line, i } = start, stops = line.variant.stops;
      const reachMs = startMs + secondsMs(start.seconds);
      if (reachMs >= best) continue;
      const atMs = this.departure(line, i, reachMs);
      if (atMs === null || atMs >= best) continue;
      const first = (j: number) => ({ line, i, j, atMs, reachMs });
      const direct = ends.get(line);
      if (direct && direct.i > i) {
        const endMs = atMs + secondsMs(stops[direct.i].t! - stops[i].t! + direct.seconds);
        if (endMs < best) { best = endMs; plan = { legs: [first(direct.i)], endMs }; }
      }
      const tried = new Map<Line, number>();
      for (let j = i + 1; j < stops.length; j++) {
        const s = stops[j], arriveMs = atMs + secondsMs(s.t! - stops[i].t!);
        if (arriveMs >= best) break;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const c of grid.get(`${cell(s.x) + a} ${cell(s.z) + b}`) ?? []) {
          if (c.end.line === line || c.end.line.route === line.route) continue;
          const d = dist(s, c.stop);
          if (d > CHANGE_REACH) continue;
          const reach2 = arriveMs + secondsMs(CHANGE_SECONDS + walkSeconds(d) + (c.end.line.route.mode === 'metro' ? METRO_ACCESS : 0)
            + (line.route.mode === 'metro' ? METRO_ACCESS : 0));
          const ahead = c.end.line.variant.stops;
          const rest = secondsMs(ahead[c.end.i].t! - c.stop.t! + c.end.seconds);
          if (reach2 + rest >= best || reach2 + rest >= (tried.get(c.end.line) ?? Infinity)) continue;
          tried.set(c.end.line, reach2 + rest);
          const at2 = this.departure(c.end.line, c.k, reach2);
          if (at2 === null || at2 + rest >= best) continue;
          best = at2 + rest;
          plan = { legs: [first(j), { line: c.end.line, i: c.k, j: c.end.i, atMs: at2, reachMs: reach2 }], endMs: best };
        }
      }
    }
    if (!plan) return null;
    const legs: TripLeg[] = [];
    let atMs = startMs, pos: Spot = from;
    const walk = (target: Spot, ms: number) => {
      if (ms > 0) legs.push({ mode: 'walk', ms, meters: Math.round(dist(pos, target) * DETOUR), points: [pos.x, pos.z, target.x, target.z] });
      pos = target;
    };
    for (const p of plan.legs) {
      const a = p.line.variant.stops[p.i], b = p.line.variant.stops[p.j], ms = secondsMs(b.t! - a.t!);
      walk({ x: a.x, z: a.z }, p.reachMs - atMs);
      legs.push({ mode: p.line.route.mode as RideLeg['mode'], ms, waitMs: p.atMs - p.reachMs, line: p.line.route.short, from: a.name, to: b.name,
        route: p.line.route.id, dir: p.line.variant.dir, fromStop: a.id, toStop: b.id, points: between(p.line.variant, a, b) });
      atMs = p.atMs + ms;
      pos = { x: b.x, z: b.z };
    }
    walk({ x: to.x, z: to.z }, plan.endMs - atMs);
    return { ms: plan.endMs - startMs, meters: legs.reduce((n, l) => n + (l.mode === 'walk' ? l.meters : 0), 0), rides: plan.legs.length, legs };
  }
}

/** Část trasy linky mezi dvěma zastávkami. */
function between(v: TransitVariant, a: TransitStop, b: TransitStop): number[] {
  const out = [a.x, a.z];
  let s = 0;
  for (let i = 2; i < v.shape.length; i += 2) {
    s += Math.hypot(v.shape[i] - v.shape[i - 2], v.shape[i + 1] - v.shape[i - 1]);
    if (s > a.s && s < b.s) out.push(v.shape[i], v.shape[i + 1]);
  }
  out.push(b.x, b.z);
  return out;
}

export const MAX_WALK_MS = 90 * 60_000;
/** Pěšky se jde, pokud MHD neušetří aspoň tolik; v dešti stačí méně. */
const SAVES_MS = 8 * 60_000, SAVES_WET_MS = 2 * 60_000;

export class Travel {
  private walks = new Map<string, WalkPath | null>();
  constructor(private walk: Walk, private net: TransitNet | null) {}

  private path(from: Spot, to: Spot): WalkPath | null {
    const key = [from.x, from.z, to.x, to.z].map(Math.round).join();
    let p = this.walks.get(key);
    if (p === undefined) this.walks.set(key, p = this.walk(from, to));
    return p;
  }

  /** ride = postava smí jet MHD (má na jízdenku). null = cíl je mimo dosah. */
  trip(from: Spot, to: Spot, startMs: number, opts: { ride: boolean; wet?: boolean }): Trip | null {
    if (dist(from, to) < 5) return { ms: 0, meters: 0, rides: 0, legs: [] };
    let foot: Trip | null = null;
    // delší přímou vzdálenost pěšky do limitu ujít nejde, hledat trasu by bylo zbytečné
    if (dist(from, to) / WALK_SPEED * 1000 < MAX_WALK_MS) {
      const p = this.path(from, to), ms = p ? Math.max(1000, Math.round(p.meters / WALK_SPEED) * 1000) : 0;
      if (p && ms <= MAX_WALK_MS) foot = { ms, meters: Math.round(p.meters), rides: 0, legs: [{ mode: 'walk', ms, meters: Math.round(p.meters), points: p.points }] };
    }
    const saves = opts.wet ? SAVES_WET_MS : SAVES_MS;
    if (!opts.ride || !this.net || (foot && foot.ms <= saves)) return foot;
    const ride = this.net.ride(from, to, startMs);
    return ride && (!foot || ride.ms + saves <= foot.ms) ? ride : foot;
  }
}

/** Kde na cestě postava po dané době je; ve voze poslední projetá zastávka nahradí polohu za jízdy. */
export function tripSpot(trip: Trip, elapsedMs: number, from: Spot): Spot {
  let left = elapsedMs, pos = from;
  for (const leg of trip.legs) {
    const end = { x: leg.points[leg.points.length - 2], z: leg.points[leg.points.length - 1] };
    const total = leg.ms + (leg.mode === 'walk' ? 0 : leg.waitMs);
    if (left >= total) { left -= total; pos = end; continue; }
    // vystoupit za jízdy nejde, postava zůstane na nástupní zastávce
    if (leg.mode !== 'walk') return { x: leg.points[0], z: leg.points[1] };
    let goal = 0;
    for (let i = 2; i < leg.points.length; i += 2) goal += Math.hypot(leg.points[i] - leg.points[i - 2], leg.points[i + 1] - leg.points[i - 1]);
    goal *= left / total;
    for (let i = 2; i < leg.points.length; i += 2) {
      const ax = leg.points[i - 2], az = leg.points[i - 1], d = Math.hypot(leg.points[i] - ax, leg.points[i + 1] - az);
      if (goal <= d) { const k = d ? goal / d : 0; return { x: ax + (leg.points[i] - ax) * k, z: az + (leg.points[i + 1] - az) * k }; }
      goal -= d;
    }
    return end;
  }
  return pos;
}

/** Doba, po kterou musí platit jízdenka: od prvního nástupu do posledního výstupu. */
export function rideSpan(trip: Trip): { fromMs: number; toMs: number } | null {
  let at = 0, from = -1, to = 0;
  for (const leg of trip.legs) {
    if (leg.mode === 'walk') { at += leg.ms; continue; }
    if (from < 0) from = at + leg.waitMs;
    at += leg.waitMs + leg.ms; to = at;
  }
  return from < 0 ? null : { fromMs: from, toMs: to };
}
