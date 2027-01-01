import { BufferGeometry, Float32BufferAttribute } from 'three';
import { lerp } from '../core/util';
import { masarykLowerRoad, LOWER_ROAD } from './masarykLowerRoad';

type Point = [number, number, number];
type Face = [Point, Point, Point];
type DeckAt = (x: number, z: number) => number | null;

// Přímé schody v ose pěších spojek OSM 335571834 a 87249741.
const A = [-529.7, 1253.1], B = [-533.1, 1270.1];
const HALF = 1.22;
export const JIRASKUV_STAIR_OPENING_START = 1267.6;
const axis = (z: number) => lerp(A[0], B[0], (z - A[1]) / (B[1] - A[1]));

// Roviny řezu jsou společné pro dlažbu, líc zdi a zábradlí.
const planes = [
  (_x: number, z: number) => z - JIRASKUV_STAIR_OPENING_START,
  (_x: number, z: number) => 1274.5 - z,
  (x: number, z: number) => HALF + .035 + x - axis(z),
  (x: number, z: number) => HALF + .035 - x + axis(z),
];

/** Z plochy ponechá části kolem otvoru a při řezu interpoluje také UV. */
export function outsideStairOpening(polygon: number[][]): number[][][] {
  if (polygon.every(p => p[2] < JIRASKUV_STAIR_OPENING_START) || polygon.every(p => p[2] > 1274.5) ||
      polygon.every(p => p[0] < -536) || polygon.every(p => p[0] > -530)) return [polygon];
  if (planes.some(side => polygon.every(p => side(p[0], p[2]) <= 0))) return [polygon];
  const outside: number[][][] = [];
  let inside = polygon;
  for (const side of planes) {
    const next: number[][] = [], rest: number[][] = [];
    for (let i = 0; i < inside.length; i++) {
      const a = inside[i], b = inside[(i + 1) % inside.length];
      const da = side(a[0], a[2]), db = side(b[0], b[2]);
      (da >= 0 ? next : rest).push(a);
      if ((da >= 0) !== (db >= 0)) {
        const p = a.map((v, k) => lerp(v, b[k], da / (da - db)));
        next.push(p);
        rest.push(p);
      }
    }
    if (rest.length >= 3) outside.push(rest);
    inside = next;
  }
  return outside;
}

/** Řezy hrany zábradlí do průchozí šířky horního nástupu. */
export function stairOpening(ax: number, az: number, bx: number, bz: number): number[] {
  const tests = planes.map(side => side(ax, az)), end = planes.map(side => side(bx, bz));
  let lo = 0, hi = 1;
  for (let i = 0; i < tests.length; i++) {
    const a = tests[i], b = end[i];
    if (a < 0 && b < 0) return [0, 1];
    if (a < 0) lo = Math.max(lo, a / (a - b));
    else if (b < 0) hi = Math.min(hi, a / (a - b));
  }
  return lo < hi ? [0, lo, hi, 1] : [0, 1];
}

function height([a, b, c]: Face, x: number, z: number): number | undefined {
  const dx = b[0] - a[0], dz = b[2] - a[2], ex = c[0] - a[0], ez = c[2] - a[2];
  const px = x - a[0], pz = z - a[2], det = dx * ez - dz * ex;
  if (Math.abs(det) < 1e-8) return;
  const u = (px * ez - pz * ex) / det, v = (dx * pz - dz * px) / det;
  if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) return a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
}

function mesh(vertices: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  g.computeVertexNormals();
  return g;
}

export function jiraskuvStairs(deckAt: DeckAt) {
  const bottom = masarykLowerRoad(A[0], A[1], LOWER_ROAD, LOWER_ROAD).inner;
  const top = deckAt(B[0], B[1]);
  if (top === null || top - bottom < 1 || top - bottom > 8) return null;
  const count = Math.ceil((top - bottom) / 0.15), rise = (top - bottom) / count;
  const offsets = [-HALF, -HALF / 2, 0, HALF / 2, HALF];
  const near = 1269.18, far = 1274.5;
  // Deska nájezdu protíná schodiště šikmo. Každý pruh podesty proto končí na své skutečné hraně.
  const ends: Point[] = [];
  for (const offset of offsets) {
    let a = near, b = far;
    if (deckAt(axis(a) + offset, a) !== null || deckAt(axis(b) + offset, b) === null) return null;
    for (let i = 0; i < 24; i++) {
      const t = (a + b) / 2;
      if (deckAt(axis(t) + offset, t) === null) a = t;
      else b = t;
    }
    const x = axis(b) + offset;
    ends.push([x, deckAt(x, b)!, b]);
  }
  const detailed: number[] = [], coarse: number[] = [], floors: Face[] = [];
  const edge = (z: number, y: number, side: number): Point => [axis(z) + side * HALF, y, z];
  const quad = (out: number[], a: Point, b: Point, c: Point, d: Point, floor = false) => {
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (floor) floors.push([a, b, c], [a, c, d]);
  };
  const topFace = (out: number[], a: number, b: number, ya: number, yb: number, floor = false) =>
    quad(out, edge(a, ya, -1), edge(b, yb, -1), edge(b, yb, 1), edge(a, ya, 1), floor);
  const guards: { ax: number; az: number; bx: number; bz: number; ha: number; hb: number; hw: number; side: number }[] = [];
  const piece = (a: Point, b: Point, side: number) => guards.push({ ax: a[0], az: a[2], bx: b[0], bz: b[2], ha: a[1], hb: b[1], hw: .1, side });
  const shell = (out: number[], a: number, b: number, ya: number, yb: number) => {
    quad(out, edge(a, bottom, -1), edge(b, bottom, -1), edge(b, yb, -1), edge(a, ya, -1));
    quad(out, edge(a, ya, 1), edge(b, yb, 1), edge(b, bottom, 1), edge(a, bottom, 1));
  };
  topFace(coarse, A[1], near, bottom, top);
  shell(coarse, A[1], near, bottom, top);
  for (let j = 0; j < count; j++) {
    const z = lerp(A[1], near, j / count), next = lerp(A[1], near, (j + 1) / count), y = bottom + (j + 1) * rise;
    quad(detailed, edge(z, y - rise, -1), edge(z, y, -1), edge(z, y, 1), edge(z, y - rise, 1));
    topFace(detailed, z, next, y, y, true);
    shell(detailed, z, next, y, y);
  }
  for (const side of [-1, 1]) piece(edge(A[1], bottom, side), edge(near, top, side), side);
  for (let i = 1; i < offsets.length; i++) {
    const a: Point = [axis(near) + offsets[i - 1], top, near], b: Point = [axis(near) + offsets[i], top, near];
    quad(detailed, a, ends[i - 1], ends[i], b, true);
    quad(coarse, a, ends[i - 1], ends[i], b);
  }
  for (const side of [-1, 1]) {
    const a = edge(near, top, side), b = ends[side < 0 ? 0 : ends.length - 1];
    piece(a, b, side);
    const c: Point = [b[0], bottom, b[2]], d = edge(near, bottom, side);
    for (const out of [detailed, coarse]) {
      if (side < 0) quad(out, d, c, b, a);
      else quad(out, a, b, c, d);
    }
  }
  return {
    mesh: mesh(detailed), far: mesh(coarse), guards, count, rise, bottom, top,
    outerJoin: guards.find(g => g.side < 0 && g.bz === ends[0][2])!,
    floorAt(x: number, z: number): number | undefined {
      if (z < A[1] - 1e-6 || z > far || Math.abs(x - axis(z)) > HALF + .05) return;
      for (let i = floors.length - 1; i >= 0; i--) {
        const y = height(floors[i], x, z);
        if (y !== undefined) return y;
      }
    },
  };
}
