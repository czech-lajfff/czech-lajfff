// Čistá logika částí města 64 × 64 m pro CityColliders: výběr okolí hráče, řezání stěn a jejich trojúhelníky.
import type { Seg } from '../world/Collision';

export const CHUNK = 64;
/** buněk výškového pole na stranu části (3,05 m, dnešní pole má 3 m) */
export const CHUNK_CELLS = 21;
/** oblast kolem hráče (polovina strany čtverce), kterou musí statické kolidery pokrýt */
export const STATIC_R = 36;
/** části se staví s předstihem a uvolňují až dál, ať se na hranici nestřídají */
export const BUILD_R = 76;
export const DROP_R = 110;
/** poloviční tloušťka stěny */
export const WALL_HALF = 0.2;

export const chunkKey = (ix: number, iz: number): string => ix + ',' + iz;

/** vzdálenost čtvercové oblasti od části (Čebyševova, 0 = bod uvnitř) */
export function chunkDistance(ix: number, iz: number, x: number, z: number): number {
  const half = CHUNK / 2;
  return Math.max(0, Math.abs((ix + 0.5) * CHUNK - x) - half, Math.abs((iz + 0.5) * CHUNK - z) - half);
}

/** části do vzdálenosti r, nejbližší první */
export function chunksAround(x: number, z: number, r: number): { ix: number; iz: number; d: number }[] {
  const out: { ix: number; iz: number; d: number }[] = [];
  for (let ix = Math.floor((x - r) / CHUNK); ix <= Math.floor((x + r) / CHUNK); ix++)
    for (let iz = Math.floor((z - r) / CHUNK); iz <= Math.floor((z + r) / CHUNK); iz++)
      out.push({ ix, iz, d: chunkDistance(ix, iz, x, z) });
  return out.sort((a, b) => a.d - b.d || a.ix - b.ix || a.iz - b.iz);
}

/** úsek stěny [ax, az, bx, bz] uvnitř části, null = mimo; stěna přes hranici patří po kusech oběma částem */
export function clipToChunk(s: Seg, ix: number, iz: number): [number, number, number, number] | null {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  let t0 = 0, t1 = 1;
  for (const [p, d, lo] of [[s.ax, dx, ix * CHUNK], [s.az, dz, iz * CHUNK]] as const) {
    const hi = lo + CHUNK;
    if (d === 0) { if (p < lo || p >= hi) return null; continue; }
    const a = (lo - p) / d, b = (hi - p) / d;
    t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  }
  if (t1 <= t0) return null;
  return [s.ax + dx * t0, s.az + dz * t0, s.ax + dx * t1, s.az + dz * t1];
}

// hranol: 0–3 spodek, 4–7 vršek; trojúhelníky proti směru hodin při pohledu zvenku
const FACES = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 5, 1, 0, 4, 5, 1, 6, 2, 1, 5, 6, 2, 7, 3, 2, 6, 7, 3, 4, 0, 3, 7, 4];

/** Hranoly vůči středu části. V okně nad mostem ponecháme celý díl bez ořezu. */
export function wallMesh(segs: readonly Seg[], ix: number, iz: number, clip = true): { vertices: Float32Array; indices: Uint32Array } | null {
  const v: number[] = [], idx: number[] = [], mx = (ix + 0.5) * CHUNK, mz = (iz + 0.5) * CHUNK;
  for (const s of segs) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < 0.3) continue;
    const c = clip ? clipToChunk(s, ix, iz) : [s.ax, s.az, s.bx, s.bz];
    if (!c) continue;
    const o = v.length / 3;
    const nx = (s.bz - s.az) / len * WALL_HALF, nz = -(s.bx - s.ax) / len * WALL_HALF;
    // U šikmého zábradlí se o stejný podíl zkrátí i výškový profil.
    const slope = s.deckGuard ? ((s.endBase ?? s.base) - s.base) / len : 0;
    const dyA = slope && slope * Math.hypot(c[0] - s.ax, c[1] - s.az);
    const dyB = slope && slope * Math.hypot(c[2] - s.ax, c[3] - s.az);
    c[0] -= mx; c[1] -= mz; c[2] -= mx; c[3] -= mz;
    const hi = s.base + Math.max(0.02, Math.min(80, s.top - s.base));
    for (const y of [s.base, hi]) {
      const a = y + dyA, b = y + dyB;
      v.push(c[0] + nx, a, c[1] + nz, c[2] + nx, b, c[3] + nz, c[2] - nx, b, c[3] - nz, c[0] - nx, a, c[1] - nz);
    }
    for (const i of FACES) idx.push(o + i);
  }
  return idx.length ? { vertices: Float32Array.from(v), indices: Uint32Array.from(idx) } : null;
}
