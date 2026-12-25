// Autobusy a trolejbusy mají trasu odsazenou od osy ulice, tramvaje leží na kolejích. Kde se obě trasy z jízdního řádu
// rozcházejí se skutečností, jel by autobus v protisměrné koleji: tady se posune doprava, ke své straně ulice.
import type { TransitRoute, TransitVariant } from '../data/types';
import { tramTrack } from './tramTrack';
import { offsetPolyline } from './trackGeom';
import SHIFTS_JSON from './laneShifts.json';
import SNAPS_JSON from './busSnaps.json';

const SHIFTS = SHIFTS_JSON as Record<string, number[][]>;
/** úsek přichycený k vozovce: [od, do, x, z, …], od a do jsou metry trasy bez přichycení */
export type Snap = number[];
/** `parts` = body v decimetrech, první celý a další jako rozdíl; `use` = úseky trasy [od, do, čísla částí za sebou …] */
export interface SnapData { parts: number[][]; use: Record<string, number[][]> }
const SNAPS = SNAPS_JSON as SnapData;

/** osa jízdního pruhu od osy ulice (m) */
const LANE_OFFSET = 1.8;

/** nejmenší příčná vzdálenost od protisměrné stopy a nejdál, kde se ještě hledá vpravo (m) */
const APART = 2.9, WRONG_SIDE = 2.5;
const CELL = 8, STEP = 4, SMOOTH = 5;

type Grid = Map<number, number[]>;
const key = (x: number, z: number) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);

/** body protisměrných stop [x, z, směr x, směr z] po dvou metrech v mřížce */
function gridOf(tracks: readonly number[][]): Grid {
  const grid: Grid = new Map(), seen = new Set<string>();
  for (const pts of tracks) for (let i = 0; i < pts.length - 2; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3], id = `${Math.round(ax * 4)},${Math.round(az * 4)},${Math.round(bx * 4)},${Math.round(bz * 4)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(l / 2)), ux = (bx - ax) / (l || 1), uz = (bz - az) / (l || 1);
    for (let k = 0; k < n; k++) {
      const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, c = key(x, z), cell = grid.get(c);
      if (cell) cell.push(x, z, ux, uz); else grid.set(c, [x, z, ux, uz]);
    }
  }
  return grid;
}

/** Posun trasy doprava po vzorcích: [délka trasy, posun, …] jen kolem míst, kde je potřeba. */
function shifts(pts: readonly number[], grid: Grid, share: number): number[] {
  const at: number[] = [], need: number[] = [];
  let any = false, s = 0;
  for (let i = 0; i < pts.length - 2; i += 2) {
    const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az, l = Math.hypot(dx, dz), ux = dx / (l || 1), uz = dz / (l || 1), n = Math.max(1, Math.round(l / STEP));
    for (let k = 0; k < n; k++) {
      const x = ax + dx * k / n, z = az + dz * k / n;
      let push = 0;
      for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
        const cell = grid.get(key(x + gx * CELL, z + gz * CELL));
        if (cell) for (let j = 0; j < cell.length; j += 4) {
          if (cell[j + 2] * ux + cell[j + 3] * uz > -0.9) continue;
          const px = cell[j] - x, pz = cell[j + 1] - z, right = -px * uz + pz * ux;
          if (Math.abs(px * ux + pz * uz) < 2 && right > -APART && right < WRONG_SIDE) push = Math.max(push, (right + APART) * share);
        }
      }
      if (push > 0.15) any = true;
      at.push(s + l * k / n);
      need.push(push > 0.15 ? push : 0);
    }
    s += l;
  }
  if (!any) return [];
  // nejdřív největší posun z okolí, pak průměr: do posunu se najíždí plynule a uvnitř úseku se nezmenší
  const window = (v: readonly number[], i: number, join: (a: number, b: number) => number) => { let m = 0; for (let j = Math.max(0, i - SMOOTH); j <= Math.min(v.length - 1, i + SMOOTH); j++) m = join(m, v[j]); return m; };
  const wide = need.map((_, i) => window(need, i, Math.max)), out: number[] = [];
  const even = wide.map((_, i) => window(wide, i, (a, b) => a + b) / (Math.min(need.length - 1, i + SMOOTH) - Math.max(0, i - SMOOTH) + 1));
  // jen lomové body, posun mezi nimi je přímkový
  const keep = (a: number, b: number): void => {
    let worst = 0.08, w = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(even[i] - even[a] - (even[b] - even[a]) * (at[i] - at[a]) / (at[b] - at[a])); if (d > worst) { worst = d; w = i; } }
    if (w >= 0) keep(a, w);
    out.push(Math.round(at[b]), Math.round(even[b] * 10) / 10);
    if (w >= 0) { out.length -= 2; keep(w, b); }
  };
  out.push(0, Math.round(even[0] * 10) / 10);
  keep(0, even.length - 1);
  return out;
}

/** Trasa posunutá doprava podle vzorků z `shifts`; mezi nimi se posun mění plynule. */
export function applyShifts(pts: readonly number[], shift: readonly number[]): number[] {
  if (!shift.length) return pts as number[];
  const out: number[] = [];
  let s = 0, j = 0;
  const put = (at: number, x: number, z: number, ux: number, uz: number) => {
    while (j + 2 < shift.length && shift[j + 2] <= at) j += 2;
    const a = shift[j], b = shift[j + 2], k = at < a || b === undefined ? 0 : (at - a) / (b - a || 1);
    const m = at < a ? 0 : b === undefined ? shift[j + 1] : shift[j + 1] + (shift[j + 3] - shift[j + 1]) * k;
    out.push(x - uz * m, z + ux * m);
  };
  let ux = 0, uz = 1, q = 0;
  for (let i = 0; i < pts.length - 2; i += 2) {
    const dx = pts[i + 2] - pts[i], dz = pts[i + 3] - pts[i + 1], l = Math.hypot(dx, dz);
    if (l) { ux = dx / l; uz = dz / l; }
    put(s, pts[i], pts[i + 1], ux, uz);
    while (q < shift.length && shift[q] <= s + 0.05) q += 2;
    for (; q < shift.length && shift[q] < s + l - 0.05; q += 2) put(shift[q], pts[i] + ux * (shift[q] - s), pts[i + 1] + uz * (shift[q] - s), ux, uz);
    s += l;
  }
  put(s, pts.at(-2)!, pts.at(-1)!, ux, uz);
  return out;
}

/** Úseky trasy [od, do, …], kde vede přes koleje jiného směru: vůz v nich nemá zůstat stát. */
function railCrossings(pts: readonly number[], grid: Grid): number[] {
  const out: number[] = [];
  let s = 0;
  for (let i = 0; i < pts.length - 2; i += 2) {
    const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az, l = Math.hypot(dx, dz), n = Math.max(1, Math.round(l / 2));
    for (let k = 0; k < n && l; k++) {
      const x = ax + dx * k / n, z = az + dz * k / n, at = Math.round(s + l * k / n);
      let on = false;
      for (let gx = -1; gx <= 1 && !on; gx++) for (let gz = -1; gz <= 1 && !on; gz++) {
        const cell = grid.get(key(x + gx * CELL, z + gz * CELL));
        if (cell) for (let j = 0; j < cell.length && !on; j += 4) on = (cell[j + 2] * dx + cell[j + 3] * dz) / l < 0.7 && Math.hypot(cell[j] - x, cell[j + 1] - z) < 2.6;
      }
      if (!on) continue;
      if (out.length && at - out[out.length - 1] < 8) out[out.length - 1] = at; else out.push(at, at);
    }
    s += l;
  }
  // dlouhý souběh není křížení
  for (let i = out.length - 2; i >= 0; i -= 2) if (out[i + 1] - out[i] > 60) out.splice(i, 2);
  return out;
}

export const variantKey = (r: TransitRoute, v: TransitVariant) => `${r.id}|${v.dir}|${v.headsign}|${v.stops.length}|${v.shape.length}`;
const lane = (v: TransitVariant) => offsetPolyline(v.shape, LANE_OFFSET);

/** Všechny posuny pro `laneShifts.json`: nejdřív mimo protisměrné koleje, pak mimo pruh protijedoucích autobusů. */
export function buildLaneShifts(routes: readonly TransitRoute[]): Record<string, number[][]> {
  const of = (modes: string[]) => routes.filter((r) => modes.includes(r.mode)).flatMap((r) => r.variants.filter((v) => v.shape.length >= 4).map((v) => [r, v] as const));
  const road = of(['bus', 'trolleybus']), rails = gridOf(of(['tram']).map(([r, v]) => tramTrack(r, v)));
  const one = road.map(([, v]) => shifts(lane(v), rails, 1)), first = road.map(([, v], i) => applyShifts(lane(v), one[i])), lanes = gridOf(first);
  const out: Record<string, number[][]> = {};
  road.forEach(([r, v], i) => { const two = shifts(first[i], lanes, 0.5); const boxes = railCrossings(applyShifts(first[i], two), rails); if (one[i].length || two.length || boxes.length) out[variantKey(r, v)] = [one[i], two, boxes]; });
  return out;
}

/** Přichycené úseky trasy. */
export function snapsOf(r: TransitRoute, v: TransitVariant, { parts, use }: SnapData = SNAPS): Snap[] {
  return (use[variantKey(r, v)] ?? []).map(([from, to, ...list]) => {
    const snap = [from, to];
    for (const i of list) {
      let x = 0, z = 0;
      const p = parts[i];
      for (let k = 0; k < p.length; k += 2) snap.push((x += p[k]) / 10, (z += p[k + 1]) / 10);
    }
    return snap;
  });
}

/** Trasa s nahrazenými úseky; `snaps` jsou seřazené a nepřekrývají se. */
export function applySnaps(pts: readonly number[], snaps: readonly Snap[]): number[] {
  if (!snaps.length) return pts as number[];
  const out: number[] = [];
  let s = 0, q = 0;
  for (let i = 0; i < pts.length; i += 2) {
    if (i) s += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    for (; q < snaps.length && snaps[q][0] <= s + 0.5; q++) for (let k = 2; k < snaps[q].length; k++) out.push(snaps[q][k]);
    if (!q || s > snaps[q - 1][1] + 0.5) out.push(pts[i], pts[i + 1]);
  }
  return out;
}

/** Trasa v jízdním pruhu bez přichycení k vozovce (vstup pro tools/build-bus-snaps.ts). */
export const laneTrack = (r: TransitRoute, v: TransitVariant, all: Record<string, number[][]> = SHIFTS): number[] =>
  (all[variantKey(r, v)] ?? []).slice(0, 2).reduce((pts, shift) => applyShifts(pts, shift), lane(v));

/** Trasa autobusu nebo trolejbusu v jízdním pruhu. */
export const roadTrack = (r: TransitRoute, v: TransitVariant): number[] => applySnaps(laneTrack(r, v), snapsOf(r, v));

/** Místo na trase po přichycení, které na trase bez něj leží v metru `s`. */
export function snappedAt(s: number, snaps: readonly Snap[]): number {
  let add = 0;
  for (const n of snaps) {
    if (s <= n[0]) break;
    let l = 0;
    for (let i = 4; i < n.length; i += 2) l += Math.hypot(n[i] - n[i - 2], n[i + 1] - n[i - 1]);
    if (s < n[1]) return n[0] + add + (s - n[0]) * l / (n[1] - n[0]);
    add += l - (n[1] - n[0]);
  }
  return s + add;
}

/** Přejezdy přes koleje na trase [od, do, …]. */
export function roadBoxes(r: TransitRoute, v: TransitVariant): number[] | undefined {
  const boxes = SHIFTS[variantKey(r, v)]?.[2], snaps = snapsOf(r, v);
  return snaps.length ? boxes?.map((s) => snappedAt(s, snaps)) : boxes;
}
