// Geometrie budov okolí Prahy (čistá logika, běží ve workeru): natočené kvádry z buildings.bin.
//  LOD0 (blízko): stěny s okny v shaderu budov města (aFac = u, v, délka stěny), sedlová, nebo plochá střecha.
//  LOD1 (střední dálka): kvádr s plochou střechou, 8 sdílených vrcholů (normály dopočítá flat shading).
//  LOD2 (daleko): jen větší stavby a bloky sloučené po buňkách CELL2 m (vesnice zůstane vidět jako shluk).
import type { RegionBuildingsData } from '../data/regionBuildingsCodec.mjs';

export interface RBGeo {
  position: Float32Array;
  color: Uint8Array;
  /** jen LOD0: normály a aFac pro shader oken */
  normal?: Float32Array;
  extra?: Float32Array;
  index: Uint32Array;
  /** obalová koule [x, y, z, r] */
  sphere: [number, number, number, number];
}

const hex = (s: string): [number, number, number] => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const WALLS = [
  ['#e9e1cf', '#efe6d2', '#ddd5c4', '#e6dccb', '#f2eee4', '#d9cdb4', '#e8d9bd', '#d3d0c6'].map(hex), // domy
  ['#e2ddd2', '#d6d9d6', '#e8d9bf', '#cdd5d8', '#ddd0c0', '#c9cfd2'].map(hex), // bytové domy
  ['#b9bcbd', '#c9c7bf', '#a9adb0', '#d0cbbf', '#9fa7ac', '#bfb6a6'].map(hex), // průmysl
  ['#e3dccd', '#d8cfbd', '#c8bfae', '#e9e2d3'].map(hex), // veřejné a zemědělské
];
const GABLE_ROOFS = ['#9a4a32', '#a5553a', '#8a3f2c', '#7d3b2c', '#5d5b5c', '#8a8178', '#a0604a'].map(hex);
const FLAT_ROOFS = ['#77767a', '#8a8a87', '#6c6f70', '#93918a', '#5f6366'].map(hex);

/** deterministický pseudonáhodný index z polohy budovy */
function pick<T>(arr: T[], x: number, z: number, salt: number): T {
  let h = (Math.floor(x * 10) * 73856093) ^ (Math.floor(z * 10) * 19349663) ^ (salt * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return arr[((h ^ (h >>> 16)) >>> 0) % arr.length];
}

/** rostoucí bufery */
class Builder {
  pos: number[] = []; col: number[] = []; nor: number[] = []; ext: number[] = []; idx: number[] = [];
  constructor(readonly full: boolean) {}
  v(x: number, y: number, z: number, c: [number, number, number], n?: [number, number, number], e?: [number, number, number]): number {
    this.pos.push(x, y, z); this.col.push(c[0], c[1], c[2]);
    if (this.full) { this.nor.push(...(n ?? [0, 1, 0])); this.ext.push(...(e ?? [0, 0, 0])); }
    return this.pos.length / 3 - 1;
  }
  /** trojúhelník otočený tak, aby jeho normála mířila ve směru (nx, ny, nz) */
  tri(a: number, b: number, c: number, nx: number, ny: number, nz: number): void {
    const P = this.pos;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  finish(): RBGeo | null {
    if (!this.idx.length) return null;
    const position = new Float32Array(this.pos);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < position.length; k += 3) {
      const x = position[k], y = position[k + 1], z = position[k + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    const g: RBGeo = { position, color: new Uint8Array(this.col), index: new Uint32Array(this.idx), sphere: [cx, cy, cz, Math.hypot(x1 - cx, y1 - cy, z1 - cz)] };
    if (this.full) { g.normal = new Float32Array(this.nor); g.extra = new Float32Array(this.ext); }
    return g;
  }
}

/** rohy natočeného obdélníku (CCW v rovině x, z při pohledu shora s osou z k jihu nehraje roli, tri() orientuje) */
function corners(x: number, z: number, l: number, w: number, a: number): number[] {
  const ux = Math.cos(a) * l / 2, uz = Math.sin(a) * l / 2, vx = -Math.sin(a) * w / 2, vz = Math.cos(a) * w / 2;
  return [x - ux - vx, z - uz - vz, x + ux - vx, z + uz - vz, x + ux + vx, z + uz + vz, x - ux + vx, z - uz + vz];
}

/** výška střechy sedlové střechy */
export function gableRise(w: number, h: number): number { return Math.max(1.2, Math.min(w * 0.42, h * 0.42, 5.5)); }

/** LOD0: budovy dlaždice. base = výška terénu pod budovou (pole pro všechny budovy souboru) */
export function buildTileLod0(d: RegionBuildingsData, base: Float32Array, start: number, count: number): RBGeo | null {
  const gb = new Builder(true);
  for (let i = start; i < start + count; i++) {
    const x = d.x[i], z = d.z[i], l = d.l[i], w = d.w[i], a = d.a[i], h = d.h[i], s = d.s[i];
    const cls = (s >> 1) & 3, gable = (s & 1) === 1;
    const y0 = base[i] - 1.5, top = base[i] + h;
    const rise = gable ? gableRise(w, h) : 0;
    const eave = top - rise;
    const wall = pick(WALLS[cls], x, z, 1);
    const roof = gable ? pick(GABLE_ROOFS, x, z, 2) : pick(FLAT_ROOFS, x, z, 3);
    const windows = cls !== 2 && h > 4.5;
    const c = corners(x, z, l, w, a);
    const vb = base[i];
    // stěny: 0–1 a 2–3 dlouhé (podél l), 1–2 a 3–0 štítové; u od začátku každé stěny (osy oken, world/facade.ts)
    for (let k = 0; k < 4; k++) {
      const ax = c[k * 2], az = c[k * 2 + 1], bx = c[((k + 1) % 4) * 2], bz = c[((k + 1) % 4) * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2 - x, mz = (az + bz) / 2 - z, ml = Math.hypot(mx, mz) || 1;
      const n: [number, number, number] = [mx / ml, 0, mz / ml];
      const wl = windows && len >= 2.4 ? len : 0;
      const p0 = gb.v(ax, y0, az, wall, n, [0, y0 - vb + 0.001, wl]);
      const p1 = gb.v(bx, y0, bz, wall, n, [len, y0 - vb + 0.001, wl]);
      const p2 = gb.v(bx, eave, bz, wall, n, [len, eave - vb, wl]);
      const p3 = gb.v(ax, eave, az, wall, n, [0, eave - vb, wl]);
      gb.tri(p0, p1, p2, n[0], 0, n[2]);
      gb.tri(p0, p2, p3, n[0], 0, n[2]);
      if (gable && k % 2 === 1) {
        // štít: trojúhelník do hřebene
        const p4 = gb.v((ax + bx) / 2, top, (az + bz) / 2, wall, n, [len / 2, top - vb, wl]);
        gb.tri(p3, p2, p4, n[0], 0, n[2]);
      }
    }
    if (gable) {
      // hřeben v ose délky
      const rx0 = (c[0] + c[6]) / 2, rz0 = (c[1] + c[7]) / 2, rx1 = (c[2] + c[4]) / 2, rz1 = (c[3] + c[5]) / 2;
      for (const [e0, e1] of [[0, 1], [2, 3]]) {
        const ax = c[e0 * 2], az = c[e0 * 2 + 1], bx = c[e1 * 2], bz = c[e1 * 2 + 1];
        // normála svahu: ven od hřebene a nahoru
        const ox = (ax + bx) / 2 - x, oz = (az + bz) / 2 - z, ol = Math.hypot(ox, oz) || 1;
        const half = w / 2, nl = Math.hypot(rise, half) || 1;
        const n: [number, number, number] = [(ox / ol) * rise / nl, half / nl, (oz / ol) * rise / nl];
        const q0 = gb.v(ax, eave, az, roof, n), q1 = gb.v(bx, eave, bz, roof, n);
        const near0 = e0 === 0 ? [rx0, rz0] : [rx1, rz1], near1 = e0 === 0 ? [rx1, rz1] : [rx0, rz0];
        const q2 = gb.v(near1[0], top, near1[1], roof, n), q3 = gb.v(near0[0], top, near0[1], roof, n);
        gb.tri(q0, q1, q2, n[0], n[1], n[2]);
        gb.tri(q0, q2, q3, n[0], n[1], n[2]);
      }
    } else {
      const n: [number, number, number] = [0, 1, 0];
      const q = [0, 1, 2, 3].map((k) => gb.v(c[k * 2], top, c[k * 2 + 1], roof, n));
      gb.tri(q[0], q[1], q[2], 0, 1, 0);
      gb.tri(q[0], q[2], q[3], 0, 1, 0);
    }
  }
  return gb.finish();
}

/** kvádr s plochou střechou z 8 sdílených vrcholů (LOD1/LOD2) */
function box(gb: Builder, c: number[], y0: number, top: number, wall: [number, number, number], roof: [number, number, number]): void {
  const cx = (c[0] + c[4]) / 2, cz = (c[1] + c[5]) / 2;
  const b = [0, 1, 2, 3].map((k) => gb.v(c[k * 2], y0, c[k * 2 + 1], wall));
  // horní vrcholy nesou barvu střechy (stěny pak přechází do tmavší barvy nahoře, na dálku nevadí)
  const t = [0, 1, 2, 3].map((k) => gb.v(c[k * 2], top, c[k * 2 + 1], roof));
  for (let k = 0; k < 4; k++) {
    const k1 = (k + 1) % 4;
    const nx = (c[k * 2] + c[k1 * 2]) / 2 - cx, nz = (c[k * 2 + 1] + c[k1 * 2 + 1]) / 2 - cz;
    gb.tri(b[k], b[k1], t[k1], nx, 0, nz);
    gb.tri(b[k], t[k1], t[k], nx, 0, nz);
  }
  gb.tri(t[0], t[1], t[2], 0, 1, 0);
  gb.tri(t[0], t[2], t[3], 0, 1, 0);
}

/** LOD1: každá stavba nad minArea m² jako kvádr (střecha v polovině sedla) */
export function buildTileLod1(d: RegionBuildingsData, base: Float32Array, start: number, count: number, minArea = 40): RBGeo | null {
  const gb = new Builder(false);
  for (let i = start; i < start + count; i++) {
    const l = d.l[i], w = d.w[i];
    if (l * w < minArea) continue;
    const x = d.x[i], z = d.z[i], s = d.s[i], h = d.h[i];
    const cls = (s >> 1) & 3, gable = (s & 1) === 1;
    const top = base[i] + h - (gable ? gableRise(w, h) * 0.5 : 0);
    box(gb, corners(x, z, l, w, d.a[i]), base[i] - 1.5, top, pick(WALLS[cls], x, z, 1), gable ? pick(GABLE_ROOFS, x, z, 2) : pick(FLAT_ROOFS, x, z, 3));
  }
  return gb.finish();
}

/** buňka sloučených bloků LOD2 (m) */
export const CELL2 = 80;

/**
 * LOD2: stavby nad bigArea m² zůstanou samostatně, menší se po buňkách CELL2 sloučí do jednoho kvádru
 * (plocha = součet ploch, výška = průměr vážený plochou, natočení podle největší stavby v buňce).
 */
export function buildTileLod2(d: RegionBuildingsData, base: Float32Array, start: number, count: number, bigArea = 600): RBGeo | null {
  const gb = new Builder(false);
  const cells = new Map<number, { a: number; x: number; z: number; h: number; y: number; ang: number; big: number }>();
  for (let i = start; i < start + count; i++) {
    const l = d.l[i], w = d.w[i], area = l * w;
    const x = d.x[i], z = d.z[i], s = d.s[i], h = d.h[i];
    const gable = (s & 1) === 1;
    const eff = h - (gable ? gableRise(w, h) * 0.5 : 0);
    if (area >= bigArea) {
      box(gb, corners(x, z, l, w, d.a[i]), base[i] - 1.5, base[i] + eff, pick(WALLS[(s >> 1) & 3], x, z, 1), gable ? pick(GABLE_ROOFS, x, z, 2) : pick(FLAT_ROOFS, x, z, 3));
      continue;
    }
    if (area < 40) continue;
    const k = Math.floor(z / CELL2) * 100000 + Math.floor(x / CELL2);
    let c = cells.get(k);
    if (!c) { c = { a: 0, x: 0, z: 0, h: 0, y: 0, ang: 0, big: 0 }; cells.set(k, c); }
    c.a += area; c.x += x * area; c.z += z * area; c.h += eff * area; c.y += base[i] * area;
    if (area > c.big) { c.big = area; c.ang = d.a[i]; }
  }
  for (const c of [...cells.values()]) {
    if (c.a < 150) continue;
    const x = c.x / c.a, z = c.z / c.a, y = c.y / c.a, h = c.h / c.a;
    // shluk domů: obdélník 3 : 2 o ploše 1,6× součtu (mezery mezi domy), nejvýš velikost buňky
    const L = Math.min(CELL2 * 0.95, Math.sqrt(c.a * 1.6 * 1.5)), W = Math.min(CELL2 * 0.95, (c.a * 1.6) / L);
    box(gb, corners(x, z, L, W, c.ang), y - 1.5, y + h, pick(WALLS[0], x, z, 1), pick(GABLE_ROOFS, x, z, 2));
  }
  return gb.finish();
}
