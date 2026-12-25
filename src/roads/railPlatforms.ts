// Nástupiště nádraží v dlaždici silnic: povrch, hrany a rampy v materiálu chodníků (sníh, mokro, noc i Ultra bez dalšího draw callu).
import { RAIL_YARDS, platformSections } from './railYards';

type Point = readonly [number, number];
type RGB = [number, number, number];
interface Mesh { v(x: number, y: number, z: number, c: RGB, u: number, s: number, hw: number, code: number, m: number): number; idx: number[] }
export interface PlatformLook { paving: RGB; slab: RGB; line: RGB; wall: RGB; pavingCode: number; plainCode: number }

/** hranová deska, vodicí čára a zbytek plochy (m od hrany) */
const SLAB = 0.85, LINE = 1;

export function addRailPlatforms(bufs: readonly Mesh[], quad: (x: number, z: number) => number, rect: { minX: number; minZ: number; maxX: number; maxZ: number },
  height: (x: number, z: number) => number, look: PlatformLook): void {
  for (const yard of RAIL_YARDS) {
    const [x0, z0, x1, z1] = yard.box;
    if (x1 < rect.minX || x0 >= rect.maxX || z1 < rect.minZ || z0 >= rect.maxZ) continue;
    for (const p of yard.platforms) {
      const cut = platformSections(p, yard.height, height);
      for (let i = 1; i < cut.length; i++) {
        const a = cut[i - 1], b = cut[i], mx = (a.l[0] + a.r[0] + b.l[0] + b.r[0]) / 4, mz = (a.l[1] + a.r[1] + b.l[1] + b.r[1]) / 4;
        // každý díl kreslí jediná dlaždice
        if (mx < rect.minX || mx >= rect.maxX || mz < rect.minZ || mz >= rect.maxZ) continue;
        const g = bufs[quad(mx, mz)];
        const across = ({ l, r }: typeof a, d: number): Point => {
          const w = Math.hypot(r[0] - l[0], r[1] - l[1]), t = d < 0 ? 1 + d / w : d / w;
          return [l[0] + (r[0] - l[0]) * t, l[1] + (r[1] - l[1]) * t];
        };
        const strip = (d0: number, d1: number, c: RGB, code: number) => {
          const id = [[a, d0], [a, d1], [b, d1], [b, d0]].map(([q, d]) => { const s = q as typeof a, w = Math.hypot(s.r[0] - s.l[0], s.r[1] - s.l[1]), o = d === Infinity ? w : (d as number) < 0 ? w + (d as number) : d as number, [x, z] = d === Infinity ? s.r : across(s, d as number);
            // napříč od osy a podél: podle nich klade dlažbu Ultra
            return g.v(x, s.y, z, c, o - w / 2, s.s, w / 2, code, 1); });
          g.idx.push(id[0], id[1], id[3], id[1], id[2], id[3]);
        };
        // u zdi budovy hrana ani čára není
        if (p.wall !== 'l') { strip(0, SLAB, look.slab, look.plainCode); strip(SLAB, LINE, look.line, look.plainCode); }
        strip(p.wall === 'l' ? 0 : LINE, -LINE, look.paving, look.pavingCode);
        strip(-LINE, -SLAB, look.line, look.plainCode);
        strip(-SLAB, Infinity, look.slab, look.plainCode);
        for (const side of ['l', 'r'] as const) {
          const [q, w] = side === 'l' ? [a, b] : [b, a], A = q[side], B = w[side];
          const id = [g.v(A[0], height(...A) - 0.3, A[1], look.wall, 0, q.s, 1, look.plainCode, 1), g.v(A[0], q.y, A[1], look.wall, 0, q.s, 1, look.plainCode, 1),
            g.v(B[0], w.y, B[1], look.wall, 0, w.s, 1, look.plainCode, 1), g.v(B[0], height(...B) - 0.3, B[1], look.wall, 0, w.s, 1, look.plainCode, 1)];
          g.idx.push(id[0], id[1], id[3], id[1], id[2], id[3]);
        }
      }
    }
  }
}
