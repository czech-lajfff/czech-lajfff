export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** plynulý přechod 0..1 s nulovou směrnicí na krajích; mimo rozsah drží 0/1 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
/** vzdálenost dvou bodů v rovině x–z */
export const distance2D = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
/** zbytek po dělení vždy v rozsahu 0..n (i pro záporné v) */
export const wrap = (v: number, n: number) => ((v % n) + n) % n;
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
/** deterministický hash → [0,1) */
export function hash01(n: number): number {
  let x = n | 0;
  x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
  x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
  return (((x >>> 16) ^ x) >>> 0) / 4294967296;
}
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** peníze v aktuálním jazyce (cs „1 200 Kč“, en „CZK 1,200“), viz src/i18n */
export { fmtMoney as formatKc } from '../i18n';
export function pointInRing(x: number, z: number, p: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function ringArea(p: ArrayLike<number>): number {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i += 2) {
    const j = (i + 2) % n;
    a += p[i] * p[j + 1] - p[j] * p[i + 1];
  }
  return a / 2;
}
/** Polyline helper: délky a vzorkování podle vzdálenosti s */
export class Polyline {
  readonly pts: number[];
  readonly cum: number[];
  readonly length: number;
  constructor(pts: number[]) {
    this.pts = pts;
    this.cum = [0];
    let L = 0;
    for (let i = 2; i < pts.length; i += 2) {
      L += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      this.cum.push(L);
    }
    this.length = L;
  }
  /** vrátí [x, z, směr (rad, atan2(dx,dz))] */
  sample(s: number): [number, number, number] {
    const { pts, cum } = this;
    s = clamp(s, 0, this.length);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const seg = cum[hi] - cum[lo] || 1;
    const t = (s - cum[lo]) / seg;
    const ax = pts[lo * 2], az = pts[lo * 2 + 1], bx = pts[hi * 2], bz = pts[hi * 2 + 1];
    return [ax + (bx - ax) * t, az + (bz - az) * t, Math.atan2(bx - ax, bz - az)];
  }
  /** je bod v délce `s` do vzdálenosti `r` od [x, z]? Totéž jako `sample`, ale bez alokace a směru. */
  within(s: number, x: number, z: number, r: number): boolean {
    const { pts, cum } = this;
    s = clamp(s, 0, this.length);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1), a = lo * 2, b = hi * 2;
    return Math.hypot(pts[a] + (pts[b] - pts[a]) * t - x, pts[a + 1] + (pts[b + 1] - pts[a + 1]) * t - z) < r;
  }
  /** projekce bodu → s */
  project(x: number, z: number): { s: number; d: number } {
    const { pts, cum } = this;
    let best = Infinity, bs = 0;
    for (let i = 0; i < pts.length - 2; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; bs = cum[i / 2] + t * Math.sqrt(l2); }
    }
    return { s: bs, d: best };
  }
  /** Jako `project`, ale dál než `reach` nepočítá: pro d < `reach` stejný výsledek, jinak `d` ≥ `reach`. */
  projectWithin(x: number, z: number, reach: number): { s: number; d: number } {
    const { pts, cum } = this, r = reach + 0.01;
    let best = Infinity, bs = 0;
    for (let i = 0; i < pts.length - 2; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      if ((ax < x - r && bx < x - r) || (ax > x + r && bx > x + r) || (az < z - r && bz < z - r) || (az > z + r && bz > z + r)) continue;
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      const px = ax + dx * t, pz = az + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; bs = cum[i / 2] + t * Math.sqrt(l2); }
    }
    return { s: bs, d: best };
  }
}

/** Douglas–Peucker: méně vrcholů u úzkých pásů (chodníky, cesty, tramvajové pásy) */
export function simplifyLine(p: ArrayLike<number>, eps: number): number[] {
  const n = p.length >> 1;
  if (n <= 2) return Array.from(p);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a * 2], az = p[a * 2 + 1], bx = p[b * 2], bz = p[b * 2 + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1e-9;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (az - p[i * 2 + 1]) - (ax - p[i * 2]) * (bz - az)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}
