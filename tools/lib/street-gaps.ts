// Je mezi ulicí, zídkami a zemí vidět pod terén? Z výšky očí se rozhlédne kolem masky (src/world/streetCut.ts) a každý paprsek,
// který se dostane pod zem, aniž by před tím narazil na nakreslenou plochu, je průhled do prázdna. Pohled shora hlídá street-cover.ts.
import type { TerrainData } from '../../src/data/types';
import type { RoadGeo } from '../../src/roads/roadGeometry';
import { surfaceHeight } from '../../src/world/heightfield';
import { inStreetCut } from '../../src/world/streetCut';

export interface Gap { /** kde paprsek vnikl pod zem */ x: number; y: number; z: number; /** odkud se díval */ from: [number, number, number] }
export interface GapOptions { x0: number; z0: number; x1: number; z1: number; /** rozestup očí (m) */ step?: number; eye?: number[]; turns?: number; pitch?: number[]; reach?: number }
const CELL = 1, MARCH = 0.1, /** tak hluboko pod zemí už to není spára (m) */ DEEP = 0.25;

export function streetGaps(geo: readonly (RoadGeo | null)[], terrain: TerrainData, { x0, z0, x1, z1, step = 3, eye = [1.7], turns = 24, pitch = [-0.5, -0.25, -0.1, 0.02, 0.15], reach = 25 }: GapOptions): { gaps: Gap[]; rays: number } {
  const cut = terrain.cut!, raw: TerrainData = { ...terrain, cut: undefined }, ax = x0 - reach, az = z0 - reach, nx = Math.ceil((x1 - x0 + 2 * reach) / CELL), nz = Math.ceil((z1 - z0 + 2 * reach) / CELL), cells: number[][] = [], tris: number[] = [];
  for (const g of geo) if (g) for (let k = 0; k < g.index.length; k += 3) {
    const P = g.position, [a, b, c] = [g.index[k] * 3, g.index[k + 1] * 3, g.index[k + 2] * 3];
    // o krok paprsku širší: jinak by v rohu buňky plochu přeskočil
    const i0 = Math.max(0, Math.floor((Math.min(P[a], P[b], P[c]) - ax - MARCH) / CELL)), i1 = Math.min(nx - 1, Math.floor((Math.max(P[a], P[b], P[c]) - ax + MARCH) / CELL)), j0 = Math.max(0, Math.floor((Math.min(P[a + 2], P[b + 2], P[c + 2]) - az - MARCH) / CELL)), j1 = Math.min(nz - 1, Math.floor((Math.max(P[a + 2], P[b + 2], P[c + 2]) - az + MARCH) / CELL));
    if (i0 > i1 || j0 > j1) continue;
    const at = tris.length; tris.push(P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) (cells[j * nx + i] ??= []).push(at);
  }
  /** nejbližší přivrácená plocha na paprsku do vzdálenosti `far`; plochy se kreslí jen z přední strany */
  const hit = (o: number[], d: number[], cell: number, far: number): number => {
    let best = far;
    for (const t of cells[cell] ?? []) {
      const ex = tris[t + 3] - tris[t], ey = tris[t + 4] - tris[t + 1], ez = tris[t + 5] - tris[t + 2], fx = tris[t + 6] - tris[t], fy = tris[t + 7] - tris[t + 1], fz = tris[t + 8] - tris[t + 2];
      const px = d[1] * fz - d[2] * fy, py = d[2] * fx - d[0] * fz, pz = d[0] * fy - d[1] * fx, det = ex * px + ey * py + ez * pz;
      if (det < 1e-9) continue;
      const sx = o[0] - tris[t], sy = o[1] - tris[t + 1], sz = o[2] - tris[t + 2], u = sx * px + sy * py + sz * pz;
      if (u < -1e-6 * det || u > det * 1.000001) continue;
      const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, v = d[0] * qx + d[1] * qy + d[2] * qz;
      if (v < -1e-6 * det || u + v > det * 1.000001) continue;
      const w = (fx * qx + fy * qy + fz * qz) / det;
      if (w > 0 && w < best) best = w;
    }
    return best;
  };
  const cellAt = (x: number, z: number) => { const i = Math.floor((x - ax) / CELL), j = Math.floor((z - az) / CELL); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : j * nx + i; };
  const top = (x: number, z: number) => { const cell = cellAt(x, z), y = 1e3 - hit([x, 1e3, z], [0, -1, 0], cell, 2e3); return Math.max(y > -900 ? y : -Infinity, inStreetCut(cut, x, z) ? -Infinity : surfaceHeight(raw, x, z)); };
  const gaps: Gap[] = []; let rays = 0;
  for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
    const ground = top(x, z); if (ground === -Infinity) continue;
    for (const up of eye) for (let t = 0; t < turns; t++) for (const p of pitch) {
      rays++;
      const a = 2 * Math.PI * (t + 0.37) / turns, d = [Math.cos(a) * Math.cos(p), Math.sin(p), Math.sin(a) * Math.cos(p)], o = [x, ground + up, z];
      let last = -1;
      for (let s = MARCH; s < reach; s += MARCH) {
        const X = o[0] + d[0] * s, Y = o[1] + d[1] * s, Z = o[2] + d[2] * s, cell = cellAt(X, Z);
        if (cell < 0) break;
        if (cell !== last) { last = cell; if (hit(o, d, cell, s + 2) < s + 2) break; }
        const inside = inStreetCut(cut, X, Z), land = surfaceHeight(inside ? terrain : raw, X, Z);
        // zem mimo masku se kreslí: paprsek, který do ní vnikne shora, ji vidí; zboku skrz masku ne
        if (!inside && Y < land) { const Xb = X - d[0] * MARCH, Yb = Y - d[1] * MARCH, Zb = Z - d[2] * MARCH; if (!inStreetCut(cut, Xb, Zb) || Yb > surfaceHeight(raw, Xb, Zb) - DEEP) break; gaps.push({ x: X, y: Y, z: Z, from: [x, o[1], z] }); break; }
        if (inside && Y < land - 1) { gaps.push({ x: X, y: Y, z: Z, from: [x, o[1], z] }); break; }
      }
    }
  }
  return { gaps, rays };
}
