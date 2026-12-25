// Společné díly synagog Josefova v Ultra: stěny a prejzové střechy přímo z hmot v josefovPlan.ts.
import * as THREE from 'three';
import { facets, type Edge, type Mass, type P3 } from '../../josefovPlan';
import { KIND, at, offset, type Mason, type P2, type Stone } from './mason';
import { V, tr } from './palace';
import { tiled } from './staronova';

export const METAL: Stone = { color: '#46484a', kind: KIND.paint, metal: 0.45, rough: 0.55 };
type M4 = THREE.Matrix4;
/** deska z obrysu v rovině rámce mezi z0 a z1 */
export const extrude = (m: Mason, f: M4, outline: P2[], holes: P2[][], z0: number, z1: number, s: Stone): void => {
  const sh = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))); for (const h of holes) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  m.mesh(new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false }), tr(f, 0, 0, z0), s);
};
/** souměrný obrys z pravé poloviny */
export const both = (half: readonly (readonly [number, number])[]): P2[] => [...half.map(([a, b]): P2 => [a, b]), ...[...half].reverse().map(([a, b]): P2 => [-a, b])];

/** rámec hrany obrysu: počátek uprostřed, místní x zleva doprava při pohledu zvenku; `at` převede vzdálenost od bodu a */
export function edgeFrame(e: Edge): { f: M4; top: P2[]; at: (u: number) => number } {
  const [nx, nz] = e.n, s = Math.sign((e.b[0] - e.a[0]) * nz - (e.b[1] - e.a[1]) * nx) || 1;
  const top = e.top.map(([d, y]): P2 => [s * (d - e.len / 2), y]);
  return { f: at((e.a[0] + e.b[0]) / 2, 0, (e.a[1] + e.b[1]) / 2, Math.atan2(nx, nz)), top: s > 0 ? top : top.reverse(), at: (u) => s * (u - e.len / 2) };
}
/** stěna pod střechou od `foot` s otvory */
export function wallOf(m: Mason, e: Edge, s: Stone, foot: number, holes?: (f: M4, w: number) => P2[][]): void {
  const { f, top } = edgeFrame(e), a = e.len / 2; m.wall(f, [[-a, foot], [a, foot], ...[...top].reverse()], holes?.(f, e.len) ?? [], s);
}
/** prejzové plochy hmoty s přesahem okapu; `x0` krajní poloha na západ, kde střecha končí za štítem (`x1` na východ) */
export function roofOf(m: Mason, mass: Mass, tiles: Stone, x0 = -Infinity, over = 0.28, x1 = Infinity, gutter = true): void {
  const plan = offset(Array.from({ length: mass.p.length / 2 }, (_, i): P2 => [mass.p[2 * i], mass.p[2 * i + 1]]), over).flatMap(([x, z]) => [Math.min(x1, Math.max(x, x0)), z]);
  for (const q of facets(mass, plan)) {
    let p: P3[] = q; const n = V(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]).cross(V(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2])); if (n.y < 0) p = [...p].reverse();
    let k = 0, best = Infinity; p.forEach((a, i) => { const b = p[(i + 1) % p.length], y = (a[1] + b[1]) / 2 - Math.hypot(a[0] - b[0], a[2] - b[2]) * 0.002; if (y < best) { best = y; k = i; } });
    tiled(m, p, tiles, [k, (k + 1) % p.length]);
    if (!gutter) continue;
    const a = p[k], b = p[(k + 1) % p.length]; m.rod(V(a[0], a[1] - 0.1, a[2]), V(b[0], b[1] - 0.1, b[2]), 0.085, METAL, 7);
  }
}
