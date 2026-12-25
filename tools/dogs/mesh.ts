// Síť psa: hladké sjednocení dílů (vzdálenostní pole) → jemná síť → zjednodušení na rozpočet s přesnými normálami.
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import type { Cone, Shape, Sheet, V3 } from './shapes';

const len = Math.hypot;
function coneDist(c: Cone, x: number, y: number, z: number): number {
  const q = c.sx ?? 1, ax = c.a[0], px = (x - ax) / q, py = y - c.a[1], pz = z - c.a[2];
  const bx = (c.b[0] - ax) / q, by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2], l2 = bx * bx + by * by + bz * bz;
  // sklon stěny kužele posune patu kolmice (jako Quilezův roundCone, spojitě i pro krátké díly)
  const l = Math.sqrt(l2) || 1e-6, t0 = (px * bx + py * by + pz * bz) / l, h = len(px - (bx / l) * t0, py - (by / l) * t0, pz - (bz / l) * t0);
  const k = Math.max(-0.95, Math.min(0.95, (c.ra - c.rb) / l)), t = Math.max(0, Math.min(1, (t0 - (h * k) / Math.sqrt(1 - k * k)) / l));
  const d = len(px - bx * t, py - by * t, pz - bz * t) - (c.ra + (c.rb - c.ra) * t);
  if (q === 1) return d;
  // zploštění mění měřítko jen napříč
  const nx = px - bx * t, ny = py - by * t, nz = pz - bz * t, n = len(nx, ny, nz) || 1;
  return d * len((nx / n) * q, ny / n, nz / n);
}
function sheetDist({ t: [a, b, c], r }: Sheet, x: number, y: number, z: number): number {
  const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], dot = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const p: V3 = [x, y, z], ba = sub(b, a), cb = sub(c, b), ac = sub(a, c), pa = sub(p, a), pb = sub(p, b), pc = sub(p, c), n = cross(ba, ac);
  const side = Math.sign(dot(cross(ba, n), pa)) + Math.sign(dot(cross(cb, n), pb)) + Math.sign(dot(cross(ac, n), pc));
  const edge = (e: V3, q: V3) => { const t = Math.max(0, Math.min(1, dot(e, q) / dot(e, e))); return len(e[0] * t - q[0], e[1] * t - q[1], e[2] * t - q[2]); };
  return (side < 2 ? Math.min(edge(ba, pa), edge(cb, pb), edge(ac, pc)) : Math.abs(dot(n, pa)) / Math.sqrt(dot(n, n))) - r;
}
const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

export interface DogMesh {
  position: Float32Array; normal: Float32Array; skinIndex: Uint8Array; skinWeight: Uint8Array;
  /** délka srsti (m), zastínění 0–1 */
  fur: Float32Array; ao: Float32Array; flow: Float32Array; index: Uint32Array;
}
export class DogField {
  private prims: { d: (x: number, y: number, z: number) => number; k: number; bone: number; fur: number; flow: V3; min: V3; max: V3 }[];
  readonly min: V3 = [9, 9, 9]; readonly max: V3 = [-9, -9, -9];
  constructor(shape: Shape) {
    const box = (pts: V3[], r: number): { min: V3; max: V3 } => ({ min: [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i])) - r) as V3, max: [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])) + r) as V3 });
    this.prims = [
      ...shape.cones.map((c) => ({ d: (x: number, y: number, z: number) => coneDist(c, x, y, z), k: c.k ?? 0.01, bone: c.bone, fur: c.fur, flow: c.flow ?? [0, -1, -1] as V3, ...box([c.a, c.b], Math.max(c.ra, c.rb)) })),
      ...shape.sheets.map((c) => ({ d: (x: number, y: number, z: number) => sheetDist(c, x, y, z), k: c.k ?? 0.01, bone: c.bone, fur: c.fur, flow: c.flow ?? [0, -1, -1] as V3, ...box(c.t, c.r) })),
    ];
    for (const p of this.prims) for (let i = 0; i < 3; i++) { this.min[i] = Math.min(this.min[i], p.min[i] - 0.01); this.max[i] = Math.max(this.max[i], p.max[i] + 0.01); }
  }
  dist(x: number, y: number, z: number): number {
    let d = 1;
    for (const p of this.prims) {
      const far = Math.max(p.min[0] - x, x - p.max[0], p.min[1] - y, y - p.max[1], p.min[2] - z, z - p.max[2]);
      if (far > d + p.k) continue;
      d = smin(d, p.d(x, y, z), p.k);
    }
    // plochá spodní strana tlapky
    return -smin(-d, y - 0.001, 0.006);
  }
  grad(x: number, y: number, z: number, e = 0.0008): V3 {
    const g: V3 = [this.dist(x + e, y, z) - this.dist(x - e, y, z), this.dist(x, y + e, z) - this.dist(x, y - e, z), this.dist(x, y, z + e) - this.dist(x, y, z - e)], l = len(...g) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
  }
  /** jemná síť po buňkách (surface nets), vrcholy dotažené na povrch */
  private fine(step: number): { pos: number[]; index: number[] } {
    const n = [0, 1, 2].map((i) => Math.ceil((this.max[i] - this.min[i]) / step) + 2), [nx, ny, nz] = n, f = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f[at(i, j, k)] = this.dist(this.min[0] + i * step, this.min[1] + j * step, this.min[2] + k * step);
    const id = new Int32Array(f.length).fill(-1), pos: number[] = [], index: number[] = [];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let sx = 0, sy = 0, sz = 0, c = 0;
      const edge = (a: number[], b: number[]) => { const u = f[at(i + a[0], j + a[1], k + a[2])], v = f[at(i + b[0], j + b[1], k + b[2])]; if (u < 0 === v < 0) return; const t = u / (u - v); sx += a[0] + (b[0] - a[0]) * t; sy += a[1] + (b[1] - a[1]) * t; sz += a[2] + (b[2] - a[2]) * t; c++; };
      for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { edge([0, p, q], [1, p, q]); edge([p, 0, q], [p, 1, q]); edge([p, q, 0], [p, q, 1]); }
      if (!c) continue;
      let x = this.min[0] + (i + sx / c) * step, y = this.min[1] + (j + sy / c) * step, z = this.min[2] + (k + sz / c) * step;
      for (let r = 0; r < 2; r++) { const g = this.grad(x, y, z), d = Math.max(-step, Math.min(step, this.dist(x, y, z))) * 0.8; x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
      id[at(i, j, k)] = pos.length / 3; pos.push(x, y, z);
    }
    const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (flip) index.push(a, c, b, a, d, c); else index.push(a, b, c, a, c, d); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const u = f[at(i, j, k)] < 0;
      if (u !== f[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !u);
      if (u !== f[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !u);
      if (u !== f[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !u);
    }
    return { pos, index };
  }
  private raw: { pos: number[]; index: number[] } | null = null;
  async mesh(triangles: number, step: number, detail: (x: number, y: number, z: number) => number): Promise<DogMesh> {
    await MeshoptSimplifier.ready;
    const { pos, index } = this.raw ??= this.fine(step), P = new Float32Array(pos), N = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const w = detail(pos[i], pos[i + 1], pos[i + 2]), g = this.grad(pos[i], pos[i + 1], pos[i + 2]);
      N[i] = g[0] * w; N[i + 1] = g[1] * w; N[i + 2] = g[2] * w;
    }
    const [out] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index), P, 3, N, 3, [0.35, 0.35, 0.35], null, triangles * 3, 1, ['Regularize']);
    const map = new Map<number, number>(), ids: number[] = [], idx = new Uint32Array(out.length);
    out.forEach((v, i) => { let m = map.get(v); if (m === undefined) { m = ids.length; map.set(v, m); ids.push(v); } idx[i] = m; });
    const n = ids.length, m: DogMesh = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), skinIndex: new Uint8Array(n * 4), skinWeight: new Uint8Array(n * 4), fur: new Float32Array(n), ao: new Float32Array(n), flow: new Float32Array(n * 3), index: idx };
    ids.forEach((v, i) => {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], g = this.grad(x, y, z, 0.002);
      m.position.set([x, y, z], i * 3); m.normal.set(g, i * 3);
      const bone = new Map<number, number>(); let sum = 0, fur = 0; const fl: V3 = [0, 0, 0];
      const ds = this.prims.map((p) => p.d(x, y, z)), low = Math.min(...ds);
      this.prims.forEach((p, k) => {
        const w = Math.exp(-(ds[k] - low) / (0.25 * p.k + 0.004)); if (w < 0.01) return;
        bone.set(p.bone, Math.max(bone.get(p.bone) ?? 0, w)); sum += w; fur += p.fur * w; const l = len(...p.flow); for (let a = 0; a < 3; a++) fl[a] += (p.flow[a] / l) * w;
      });
      const top = [...bone].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((a, b) => a + b[1], 0); let left = 255;
      top.forEach(([b, w], k) => { const q = k === top.length - 1 ? left : Math.min(left, Math.round((w / tot) * 255)); left -= q; m.skinIndex[i * 4 + k] = b; m.skinWeight[i * 4 + k] = q; });
      m.fur[i] = fur / sum;
      // srst leží na povrchu: směr se promítne do tečné roviny
      const t = fl[0] * g[0] + fl[1] * g[1] + fl[2] * g[2]; for (let a = 0; a < 3; a++) fl[a] -= g[a] * t; const l = len(...fl) || 1; m.flow.set(fl.map((a) => a / l), i * 3);
      let ao = 0; for (const s of [0.012, 0.03, 0.065]) ao += Math.max(0, s - this.dist(x + g[0] * s, y + g[1] * s, z + g[2] * s)) / s; m.ao[i] = Math.max(0, 1 - ao * 0.42);
    });
    return m;
  }
}
