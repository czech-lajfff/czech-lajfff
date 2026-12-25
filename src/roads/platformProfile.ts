// Půdorysy nástupišť v metrech, bez renderovacího stavu. Otevřená linie značí nástupní hranu,
// uzavřený obrys ostrůvku má přednost před jakýmkoli odhadem šířky.
import { ShapeUtils, Vector2 } from 'three';
import type { RoadRec, RailRec } from '../data/types';

export type Point = readonly [number, number];
export interface PlatformRec {
  id: number;
  p: readonly number[];
  area: boolean;
  tactile: boolean;
  surface?: string;
  width?: number;
}
export interface Bounds { x0: number; z0: number; x1: number; z1: number }
export const bounds = (points: readonly Point[]): Bounds => ({
  x0: Math.min(...points.map(p => p[0])), x1: Math.max(...points.map(p => p[0])),
  z0: Math.min(...points.map(p => p[1])), z1: Math.max(...points.map(p => p[1])),
});
export const intersects = (a: Bounds, b: Bounds) => a.x1 >= b.x0 && a.x0 <= b.x1 && a.z1 >= b.z0 && a.z0 <= b.z1;
export const pointsOf = (p: ArrayLike<number>): Point[] => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);
export const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Kladný směr je napravo od hrany. Hledá protější souběžné úseky, nikoli odbočku/přechod v koncovém uzlu. */
export function parallelOffsets(a: Point, b: Point, line: ArrayLike<number>): number[] {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  if (len < 0.01) return [];
  const ux = dx / len, uz = dz / len;
  const out: number[] = [];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const x = line[i] - a[0], z = line[i + 1] - a[1], vx = line[i + 2] - line[i], vz = line[i + 3] - line[i + 1];
    const along = vx * ux + vz * uz;
    if (Math.abs(along) < Math.max(0.01, Math.hypot(vx, vz) * 0.87)) continue;
    const s = x * ux + z * uz;
    const lo = Math.max(0, Math.min(s, s + along)), hi = Math.min(len, Math.max(s, s + along));
    if (hi - lo < Math.min(1, len / 3)) continue;
    const t = ((lo + hi) / 2 - s) / along;
    out.push(ux * (z + t * vz) - uz * (x + t * vx));
  }
  return out;
}

function trackSide(a: Point, b: Point, rails: readonly RailRec[]): number {
  let nearest = Infinity;
  for (const r of rails) {
    if (r.t !== 'tram' || r.bridge || r.tunnel) continue;
    for (const d of parallelOffsets(a, b, r.p)) if (Math.abs(d) < Math.abs(nearest)) nearest = d;
  }
  return Math.abs(nearest) >= 0.9 && Math.abs(nearest) <= 4 ? Math.sign(nearest) : 0;
}

/** Odsazení vrcholů lomené hrany, bez dvojitého pásu v lomu. Dlouhé mitery omezujeme. */
export function offsetEdge(edge: readonly Point[], offset: number): Point[] {
  return edge.map(([x, z], i) => {
    const normal = (a: Point, b: Point) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      return [-dz / len, dx / len];
    };
    const [nx, nz] = normal(edge[Math.max(0, i - 1)], edge[i || 1]);
    const [mx, mz] = normal(edge[Math.min(i, edge.length - 2)], edge[Math.min(i + 1, edge.length - 1)]);
    const scale = offset / Math.max(1, 1 + nx * mx + nz * mz);
    return [x + (nx + mx) * scale, z + (nz + mz) * scale];
  });
}

export interface PlatformProfile {
  outline: Point[];
  /** U otevřené hrany plynulé pásy: kamenný lem, případně varovný pás, zbytek chodníku. */
  bands?: Point[][];
  /** U ostrůvku případná nástupní strana určená z polohy kolejí. */
  boarding: number[];
  /** Zadní strana navazuje na pěší plochu, nikoli do vozovky. */
  openBack?: boolean;
}

export function boardingProfile(rec: PlatformRec, roads: readonly RoadRec[], rails: readonly RailRec[],
  car: (road: RoadRec) => boolean): PlatformProfile | undefined {
  const edge = pointsOf(rec.p).filter((p, i, ps) => !i || p[0] !== ps[i - 1][0] || p[1] !== ps[i - 1][1]);
  if (edge.length < 2) return;
  if (rec.area) {
    if (edge.length < 3) return;
    let area = 0;
    for (let i = 1; i + 1 < edge.length; i++) area += cross(edge[0], edge[i], edge[i + 1]);
    const boarding = rec.tactile ? edge.flatMap((p, i) =>
      trackSide(p, edge[(i + 1) % edge.length], rails) === -Math.sign(area) ? [i] : []) : [];
    return { outline: edge, boarding };
  }
  const spans = edge.slice(1).map((b, i) => [edge[i], b] as const);
  // Nejdelší segment určuje stranu; krátký zalomený nos neotočí celý profil.
  const longest = spans.reduce((m, s) => length(s) > length(m) ? s : m);
  const side = -trackSide(...longest, rails);
  if (!side) return;
  let walk = 0, limit = Infinity;
  for (const r of roads) {
    if (r.bridge || r.tunnel) continue;
    const carriage = car(r);
    if (r.t !== 'footway' && !carriage) continue;
    for (const [a, b] of spans) for (const v of parallelOffsets(a, b, r.p)) {
      const d = v * side;
      if (carriage) {
        // Vozovka na zadní straně: ostrůvek nesmí spolknout samostatný jízdní pruh.
        // Typová šířka jednosměrky může už hranu překrývat. Zachovej aspoň prostor u její osy.
        if (d > 1.8 && d <= 12) limit = Math.min(limit, Math.max(d - r.w / 2, d * 0.5));
      } else if (d >= 0 && d <= 7) walk = Math.max(walk, d + r.w / 2);
    }
  }
  const width = Math.min(limit, Math.max(rec.width ?? 2.4, walk));
  return edgeProfile(edge, width * side, rec.tactile, width < limit);
}

const length = ([a, b]: readonly [Point, Point]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function edgeProfile(edge: Point[], width: number, tactile: boolean, openBack = false): PlatformProfile {
  const back = offsetEdge(edge, width);
  const side = Math.sign(width);
  const bands = [edge, offsetEdge(edge, side * 0.15)];
  if (tactile) bands.push(offsetEdge(edge, side * 0.47));
  bands.push(back);
  return { outline: [...edge, ...back.slice().reverse()], bands, boarding: [], openBack };
}

export function triangulate(outline: Point[]): Point[][] {
  return ShapeUtils.triangulateShape(outline.map(([x, z]) => new Vector2(x, z)), [])
    .map(t => t.map(i => outline[i]));
}

/** Polygon vnitřní/vnější vůči konvexnímu výřezu. Každý vnější díl má samostatný interiér. */
export function partition<V>(poly: V[], cutter: readonly Point[], point: (v: V) => Point,
  lerp: (a: V, b: V, t: number) => V): { inside: V[]; outside: V[][] } {
  const outside: V[][] = [];
  const sign = Math.sign(cutter.slice(1, -1).reduce((a, b, i) => a + cross(cutter[0], b, cutter[i + 2]), 0));
  if (!sign) return { inside: [], outside: [poly] };
  let inside = poly;
  for (let i = 0; i < cutter.length && inside.length >= 3; i++) {
    const a = cutter[i], b = cutter[(i + 1) % cutter.length];
    const kept: V[] = [], lost: V[] = [];
    for (let k = 0; k < inside.length; k++) {
      const p = inside[k], q = inside[(k + 1) % inside.length];
      const d = cross(a, b, point(p)) * sign, e = cross(a, b, point(q)) * sign;
      if (d >= -1e-8) kept.push(p);
      if (d < -1e-8) lost.push(p);
      if ((d < -1e-8) !== (e < -1e-8)) {
        const v = lerp(p, q, d / (d - e));
        kept.push(v); lost.push(v);
      }
    }
    inside = kept;
    if (lost.length >= 3) outside.push(lost);
  }
  return inside.length >= 3 ? { inside, outside } : { inside: [], outside: [poly] };
}
