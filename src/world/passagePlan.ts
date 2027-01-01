// Půdorys skutečného průchodu: průnik domu (včetně dvorů) a pásu kolem osy z OSM.
// Worker jej spočítá jednou; stejné otvory, ostění a obrys volného prostoru dostane Collision.
import clipping, { type Pair, type Polygon } from 'polygon-clipping';
import { GridIndex } from '../city/spatial';
import type { RoadRec } from '../data/types';
import { PASSAGE_H, PASSAGE_EPS as EPS, inPassage, type PassagePlan } from './passageShape';

type Height = (x: number, z: number) => number;
interface Box { minX: number; minZ: number; maxX: number; maxZ: number }
function box(points: ArrayLike<number>, pad = 0): Box {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(points[i], minX); maxX = Math.max(points[i], maxX);
    minZ = Math.min(points[i + 1], minZ); maxZ = Math.max(points[i + 1], maxZ);
  }
  return { minX: minX - pad, minZ: minZ - pad, maxX: maxX + pad, maxZ: maxZ + pad };
}
const intersects = (a: Box, b: Box) => a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
const ring = (p: ArrayLike<number>): Pair[] => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);

interface Strip { a: Pair; b: Pair; poly: Polygon; box: Box }
function makeStrips(roads: RoadRec[]): Strip[] {
  const strips: Strip[] = [];
  for (const r of roads) {
    // Výchozí šířka ulice z pipeline bývá větší než průjezd; vynecháme i přehnaně široké miter spoje.
    const w = Math.max(1.2, Math.min(1.9, r.w / 2));
    const pts = ring(r.p).filter(([x, z], i) => !i || Math.hypot(x - r.p[2 * i - 2], z - r.p[2 * i - 1]) > EPS);
    const dirs = pts.slice(1).map(([x, z], i): Pair => {
      const dx = x - pts[i][0], dz = z - pts[i][1], l = Math.hypot(dx, dz);
      return [dx / l, dz / l];
    });
    const section = (i: number, side: number): Pair => {
      const [x, z] = pts[i], prev = dirs[i - 1], next = dirs[i];
      if (!prev || !next) {
        const [dx, dz] = (prev ?? next)!;
        // Tolerance pro OSM uzel téměř na fasádě, nebo napojení dvou samostatných OSM cest.
        const end = prev ? 1 : -1;
        return [x + dx * end * 1.25 - dz * w * side, z + dz * end * 1.25 + dx * w * side];
      }
      const m = Math.min(w * 1.5, w / Math.max(0.1, 1 + prev[0] * next[0] + prev[1] * next[1]));
      return [x - (prev[1] + next[1]) * m * side, z + (prev[0] + next[0]) * m * side];
    };
    for (let i = 0; i < dirs.length; i++) {
      const poly: Polygon = [[section(i, 1), section(i, -1), section(i + 1, -1), section(i + 1, 1)]];
      strips.push({ a: pts[i], b: pts[i + 1], poly, box: box(poly[0].flat()) });
    }
  }
  return strips;
}
export function passagePlanner(roads: RoadRec[], height: Height, plain = false) {
  const idx = new GridIndex<Strip>(40);
  for (const s of makeStrips(roads)) idx.add('passages', s, s.box.minX, s.box.minZ, s.box.maxX, s.box.maxZ);
  return (rings: ArrayLike<number>[]): PassagePlan | undefined => {
    const b = box(rings[0]);
    const near = idx.query((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2)
      .filter((s) => intersects(s.box, b));
    const plan = planPassage(rings, near, height);
    if (plain && plan) { plan.plain = true; plan.lights.length = 0; }
    return plan;
  };
}
function planPassage(rings: ArrayLike<number>[], near: Strip[], height: Height): PassagePlan | undefined {
  if (!near.length) return undefined;
  const outer = rings.map(ring);
  const merged = clipping.union(near[0].poly, ...near.slice(1).map((s) => s.poly));
  const polys = clipping.intersection(outer, merged);
  if (!polys.length) return undefined;
  const plan: PassagePlan = { opens: rings.map(() => ({})), walls: [], floors: [], lights: [] };
  const boundaries = outer.flatMap((r, ri) => r.flatMap(([x, z], i) => {
    const [ex, ez] = r[(i + 1) % r.length], l = Math.hypot(ex - x, ez - z);
    return l > EPS ? [{ ri, i, x, z, l, dx: (ex - x) / l, dz: (ez - z) / l }] : [];
  }));
  for (const polygon of polys) {
    let hasPortal = false;
    const walls: PassagePlan['walls'] = [];
    // polygon-clipping může sloučit souběžné hrany. Najdeme překryv se všemi původními hranami, ne jen s jednou.
    for (const p of polygon) for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < EPS) continue;
      let portal = false;
      for (const { ri, i: edge, x, z, l, dx, dz } of boundaries) {
        const ax = a[0] - x, az = a[1] - z, bx = b[0] - x, bz = b[1] - z;
        if (Math.abs(ax * dz - az * dx) > EPS || Math.abs(bx * dz - bz * dx) > EPS) continue;
        const t0 = ax * dx + az * dz, t1 = bx * dx + bz * dz, lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(l, Math.max(t0, t1));
        if (hi - lo <= EPS) continue;
        (plan.opens[ri][edge] ??= []).push([lo, hi]);
        portal = hasPortal = true;
      }
      if (!portal) walls.push({ a, b, ay: height(...a) + PASSAGE_H, by: height(...b) + PASSAGE_H });
    }
    // Slepě vyříznutá kapsa bez vstupu není průchod.
    if (hasPortal) {
      plan.floors.push(polygon.map((p) => p.slice(0, -1).flat()));
      plan.walls.push(...walls);
    }
  }
  if (!plan.floors.length) return undefined;
  for (const s of plan.opens) for (const iv of Object.values(s)) iv.sort((a, b) => a[0] - b[0]);

  for (const { a, b } of near) {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
    for (let i = 0; i <= n; i++) {
      const x = a[0] + (b[0] - a[0]) * i / n, z = a[1] + (b[1] - a[1]) * i / n;
      if (inPassage(plan, x, z) && !plan.lights.some((l) => Math.hypot(l.x - x, l.z - z) < 7)) plan.lights.push({ x, z, y: height(x, z) });
    }
  }
  return plan;
}
