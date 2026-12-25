// Dopočítané chodníky podél vozovky (strana podle OSM, šířka podle třídy silnice) a nástupiště mimo průjezd tramvaje.
// Kde vede kolej hned vedle vozovky, chodník ji dřív zakryl i s kolejnicemi. Čistá logika bez three.js.
import type { RailRec, RoadRec } from '../data/types';

/** hrana chodníku nebo nástupiště od osy koleje: polovina vozu 1,25 m a mezera 7 cm */
export const PLATFORM_GAUGE = 1.32;
/** užší chodník se nekreslí (m) */
export const WALK_MIN = 0.6;
/** u zastávky smí ostrůvek o tolik do krajního pruhu (auto jede dál od kraje) a chce být aspoň tak široký (m) */
const STOP_REACH = 0.8, STOP_WIDTH = 1.6;
/** ostrůvek u zastávky do této vzdálenosti od ní (m) */
export const STOP_NEAR = 32;
/** druhá kolej do této vzdálenosti za zbytkem chodníku (m) */
const BETWEEN = 2.6;
/** kam sahá domyšlené nástupiště před čelo zastávky a za něj (m) */
const PLATFORM_AHEAD = 4, PLATFORM_BEHIND = 34, PLATFORM_SIDE = 9;
/** chodec od osy koleje: hrana chodníku a půl těla (m) */
export const WALKER_GAUGE = 1.55;
/** šířka dopočítaného chodníku podle třídy silnice (m) */
export const SIDEWALK_W: Record<string, number> = { primary: 2.6, secondary: 2.4, tertiary: 2.2 };
export const SIDEWALK_MIN_W = 1.9;
const CELL = 16, FAR = 6;

/** osy tramvajových kolejí dlaždice v mřížce */
export class TrackAxes {
  private readonly cells = new Map<number, number[]>();
  readonly empty: boolean;

  constructor(rails: readonly RailRec[]) {
    let n = 0;
    for (const r of rails) {
      if (r.t !== 'tram' || r.bridge || r.tunnel) continue;
      for (let i = 2; i < r.p.length; i += 2) {
        const ax = r.p[i - 2], az = r.p[i - 1], bx = r.p[i], bz = r.p[i + 1];
        n++;
        for (let ix = Math.floor((Math.min(ax, bx) - FAR) / CELL); ix <= Math.floor((Math.max(ax, bx) + FAR) / CELL); ix++) {
          for (let iz = Math.floor((Math.min(az, bz) - FAR) / CELL); iz <= Math.floor((Math.max(az, bz) + FAR) / CELL); iz++) {
            const k = this.key(ix, iz), c = this.cells.get(k);
            if (c) c.push(ax, az, bx, bz); else this.cells.set(k, [ax, az, bx, bz]);
          }
        }
      }
    }
    this.empty = n === 0;
  }

  private key(ix: number, iz: number): number { return (ix + 32768) * 65536 + iz + 32768; }

  /** nejbližší bod osy koleje a vzdálenost k ní (do FAR m, jinak null) */
  nearest(x: number, z: number): { x: number; z: number; d: number } | null {
    const c = this.cells.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!c) return null;
    let d2 = FAR * FAR, nx = 0, nz = 0, found = false;
    for (let k = 0; k < c.length; k += 4) {
      const ax = c[k], az = c[k + 1], dx = c[k + 2] - ax, dz = c[k + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t, pz = az + dz * t, q = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (q < d2) { d2 = q; nx = px; nz = pz; found = true; }
    }
    return found ? { x: nx, z: nz, d: Math.sqrt(d2) } : null;
  }

  distance(x: number, z: number): number { return this.nearest(x, z)?.d ?? Infinity; }
}

/** sousední dlaždice, do kterých zasahují silnice s chodníkem: jejich koleje chodník také zúží */
export function edgeTileKeys(roads: readonly RoadRec[], tx: number, tz: number, size: number): string[] {
  const keys = new Set<string>();
  for (const r of roads) {
    if (r.bridge || r.tunnel || FOOT.has(r.t)) continue;
    for (let i = 2; i < r.p.length; i += 2) {
      const x0 = Math.min(r.p[i - 2], r.p[i]) - 10, x1 = Math.max(r.p[i - 2], r.p[i]) + 10, z0 = Math.min(r.p[i - 1], r.p[i + 1]) - 10, z1 = Math.max(r.p[i - 1], r.p[i + 1]) + 10;
      for (let ix = Math.floor(x0 / size); ix <= Math.floor(x1 / size); ix++) for (let iz = Math.floor(z0 / size); iz <= Math.floor(z1 / size); iz++) {
        if (ix !== tx || iz !== tz) keys.add(`${ix},${iz}`);
      }
    }
  }
  return [...keys];
}
/** autobusové zastávky v tramvajovém pásu: do 5 m od koleje i od cesty jen pro autobusy, která po kolejích vede */
export function stopsOnTramStrip<S extends { x: number; z: number }>(stops: readonly S[], roads: readonly RoadRec[], rails: readonly RailRec[]): S[] {
  const lanes = roads.filter((r) => r.t === 'busway' && !r.bridge && !r.tunnel).map((r) => ({ ...r, t: 'tram' }));
  if (!stops.length || !lanes.length) return [];
  const strip = new TrackAxes(lanes), axes = new TrackAxes(rails);
  return stops.filter((s) => {
    const q = strip.nearest(s.x, s.z);
    return !!q && q.d < 5 && axes.distance(q.x, q.z) < 1;
  });
}
const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track', 'bridleway', 'corridor', 'crossing']);

/** příčný rozsah chodníku od osy silnice; edge = hrana u koleje, kterou je třeba uzavřít obrubníkem */
export interface WalkSpan { u0: number; u1: number; near: boolean; far: boolean }

export interface WalkRules {
  /** u zastávky smí vzniknout nástupní ostrůvek mezi vozovkou a kolejí */
  stop?: boolean;
  /** jednosměrný pás: u koleje má střední dělicí pás, ne chodník */
  oneway?: boolean;
  /** o kolik smí ostrůvek do krajního pruhu (stopReach) */
  reach?: number;
}

/** o kolik m může ostrůvek do vozovky, aby auto v krajním pruhu (střed `lane` m od osy) jelo aspoň 30 cm od něj */
export function stopReach(hw: number, lane: number): number {
  return Math.max(STOP_REACH, Math.min(2.2, hw - Math.abs(lane) - 1.25));
}

/**
 * Co z chodníku [hw, hw + sw] zbývá mimo průjezd: `at(u)` = vzdálenost bodu u metrů od osy silnice k nejbližší koleji.
 * Kolej mezi vozovkou a chodníkem nechá širší z obou částí, zbytek sevřený mezi dvěma kolejemi zmizí. U zastávky se
 * pruh mezi vozovkou a kolejí doplní na ostrůvek.
 */
export function walkSpan(hw: number, sw: number, at: (u: number) => number, { stop = false, oneway = false, reach = STOP_REACH }: WalkRules = {}): WalkSpan | null {
  const STEP = 0.05, end = hw + sw, from = stop ? hw - reach : hw;
  let b0 = Infinity, b1 = -Infinity;
  for (let u = from; u <= end + 1e-6; u += STEP) if (at(u) < PLATFORM_GAUGE) { b0 = Math.min(b0, u); b1 = u; }
  if (b0 === Infinity) return { u0: hw, u1: end, near: false, far: false };
  let u0 = hw, u1 = b0 - STEP;
  const beyond = end - (b1 + STEP);
  if (beyond > u1 - hw && beyond >= WALK_MIN) {
    for (let u = end; u <= end + BETWEEN; u += 0.2) if (at(u) < 0.25) return null;
    return { u0: b1 + STEP, u1: end, near: true, far: false };
  }
  if (oneway && !stop) return null;
  if (stop) u0 = Math.min(hw, Math.max(from, u1 - STOP_WIDTH));
  if (u1 - u0 < WALK_MIN) return null;
  return { u0, u1, near: u0 < hw, far: true };
}

/** nejširší mezera mezi vozovkou a průjezdem tramvaje, která se u zastávky doplní na nástupiště (m) */
export const ISLAND_MAX = 4;

/** ostrůvek vedle ulice bez chodníku: celá mezera mezi vozovkou a průjezdem koleje, do jízdního pruhu nesahá */
export function gapIsland(hw: number, at: (u: number) => number): WalkSpan | null {
  const STEP = 0.05;
  for (let u = hw; u <= hw + ISLAND_MAX + 1e-6; u += STEP) if (at(u) < PLATFORM_GAUGE) return u - STEP - hw < WALK_MIN ? null : { u0: hw, u1: u - STEP, near: false, far: true };
  return null;
}

/**
 * Leží okraj vozovky (x1, z1) ulice s osou (x, z) vedle nástupiště? Zastávka [sx, sz, směr] je na ose trasy (u dvojice kolejí
 * mezi nimi), nástupiště vpravo od ní a od čela zastávky dozadu.
 */
export function besidePlatform(sx: number, sz: number, h: number, x: number, z: number, x1: number, z1: number, more = 0): boolean {
  const fx = Math.sin(h), fz = Math.cos(h), right = (z1 - sz) * fx - (x1 - sx) * fz, ahead = (x1 - sx) * fx + (z1 - sz) * fz;
  return right > 0 && right < PLATFORM_SIDE && ahead < PLATFORM_AHEAD + more && ahead > -PLATFORM_BEHIND - more && (z - sz) * fx - (x - sx) * fz > right;
}

/** kudy (m od osy silnice) jde chodec po dopočítaném chodníku, který chce ve vzdálenosti `want`; null = chodník tu není */
export function walkerOffset(want: number, hw: number, sw: number, at: (u: number) => number, oneway: boolean): number | null {
  const s = walkSpan(hw, sw, at, { oneway });
  if (!s) return null;
  if (!s.near && !s.far) return at(want) < WALKER_GAUGE ? null : want;
  const u = Math.max(s.u0 + 0.3, Math.min(s.u1 - 0.3, want));
  return at(u) < WALKER_GAUGE ? null : u;
}

/** odsune body nástupiště, které zasahují do průjezdu, kolmo od osy nejbližší koleje na jeho hranu */
export function clearOfTracks(p: readonly number[], axes: TrackAxes, gauge = PLATFORM_GAUGE): number[] {
  const out = [...p];
  for (let i = 0; i < out.length; i += 2) for (let pass = 0; pass < 2; pass++) {
    const n = axes.nearest(out[i], out[i + 1]);
    if (!n || n.d >= gauge || n.d < 0.05) break;
    out[i] = n.x + (out[i] - n.x) * gauge / n.d;
    out[i + 1] = n.z + (out[i + 1] - n.z) * gauge / n.d;
  }
  return out;
}
