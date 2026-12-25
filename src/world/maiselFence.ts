// Modrá kovaná mříž předzahrádky Maiselovy synagogy do Maiselovy ulice: kamenná podezdívka s břidlicovou krytinou, sloupky
// s lucernami a dvoukřídlá brána s lomenými oblouky. Čára z hrany záhonů v OSM, výšky a členění z fotografií (docs/visuals).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { FENCE_BLUE, FENCE_GLASS } from './fencePaint';

type XZ = [number, number];
/** úseky mřížky v souřadnicích modelu (−x do ulice); mezi nimi je brána */
export const FENCE_RUNS: [XZ, XZ][] = [[[-21.56, -13.32], [-22.8, -3.42]], [[-23.31, -0.15], [-24.18, 7.88]]];
/** podezdívka, mříž, sloupek a lucerna nad patou (m) */
export const FENCE = { base: 0.62, cap: 0.72, solid: 1.02, rail: 2.3, tip: 2.85, post: 2.9, lamp: 3.55, thick: 0.42, step: 3.1, gate: 2.75 };
/** paty sloupků na úseku včetně obou konců; `lamp` = sloupek s lucernou */
export function fencePosts([a, b]: [XZ, XZ]): { x: number; z: number; lamp: boolean }[] {
  const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / FENCE.step);
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a[0] + (b[0] - a[0]) * i / n, z: a[1] + (b[1] - a[1]) * i / n, lamp: i % 2 === 0 }));
}
/** lucerny na mříži ve světě; synagoga stojí v `c` natočená o `a` (TOWERS) */
export const fenceLamps = (c: XZ, a: number): { x: number; z: number }[] => FENCE_RUNS.flatMap((run) => fencePosts(run)).filter((p) => p.lamp)
  .map(({ x, z }) => ({ x: c[0] + x * Math.cos(a) - z * Math.sin(a), z: c[1] + x * Math.sin(a) + z * Math.cos(a) }));
/** otevřená křídla brány: od krajního sloupku dovnitř zahrádky, aby šlo projít ke dveřím */
export const GATE_LEAVES: [XZ, XZ][] = [[FENCE_RUNS[0][1], [FENCE_RUNS[0][1][0] + 1.62, FENCE_RUNS[0][1][1] - 0.3]], [FENCE_RUNS[1][0], [FENCE_RUNS[1][0][0] + 1.62, FENCE_RUNS[1][0][1] + 0.3]]];

/** podíl světla, které na mříž v Ultra nedopadne; stone.ts podle něj pozná nátěr, který v šeru zešedne (hydry Čechova mostu mají jiný) */
export const FENCE_SHADE = 0.75;
const BLUE = FENCE_BLUE, STONE = '#978b79', SLATE = '#5a5b5c', GLOW = FENCE_GLASS;

export function maiselFence(k: TowerKit): void {
  const F = FENCE, near = k.lod === 0;
  /** hranol podél úsečky mezi výškami nad zemí na koncích */
  const bar = (a: XZ, b: XZ, y0: number, y1: number, w: number, color: string, metal = 0): void => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ga = k.ground(...a), gb = k.ground(...b), g = new THREE.BoxGeometry(l, y1 - y0, w), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = p.getX(i) / l + 0.5; p.setY(i, p.getY(i) + (y0 + y1) / 2 + ga + (gb - ga) * t); }
    g.computeVertexNormals();
    k.add(g.rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0])).translate((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2), color, metal);
  };
  const upright = (x: number, z: number, y0: number, y1: number, r: number, sides: number, tip = r): void => { k.add(new THREE.CylinderGeometry(tip, r, y1 - y0, sides, 1, true).translate(x, k.ground(x, z) + (y0 + y1) / 2, z), BLUE); };
  for (const run of FENCE_RUNS) {
    const [a, b] = run, l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / l * F.thick / 2, nz = -(b[0] - a[0]) / l * F.thick / 2;
    bar(a, b, -1, F.base, F.thick, STONE);
    const p = [a[0] + nx, a[1] + nz, b[0] + nx, b[1] + nz, b[0] - nx, b[1] - nz, a[0] - nx, a[1] - nz], top = Math.max(k.ground(...a), k.ground(...b)) + F.tip;
    k.wall(p, top); k.roofEaves.push({ p, y: top });
    if (k.lod > 1) continue;
    bar(a, b, F.base, F.cap, F.thick + 0.1, SLATE);
    for (const y of near ? [F.cap + 0.08, F.solid, F.rail] : [F.solid, F.rail]) bar(a, b, y, y + 0.05, 0.05, BLUE);
    for (const { x, z, lamp } of fencePosts(run)) {
      upright(x, z, F.cap, F.post, 0.065, near ? 6 : 3);
      if (!lamp) continue;
      const g = k.ground(x, z), s = near ? 6 : 4;
      k.add(new THREE.CylinderGeometry(0.19, 0.11, 0.38, s, 1, true).translate(x, g + F.post + 0.27, z), GLOW);
      k.add(new THREE.ConeGeometry(0.25, 0.26, s, 1, true).translate(x, g + F.post + 0.59, z), BLUE);
    }
    if (near) { const n = Math.round(l / 0.21); for (let i = 1; i < n; i++) upright(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, F.cap, i % 2 ? F.tip : F.rail + 0.2, 0.02, 3, 0.012); }
  }
  if (!near) return;
  for (const [a, b] of GATE_LEAVES) {
    bar(a, b, 0.1, 0.78, 0.05, BLUE); bar(a, b, 1.62, 1.68, 0.05, BLUE);
    for (let i = 1; i <= 8; i++) { const t = i / 8, u = Math.abs(t - 0.5) * 2; upright(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.75, F.gate - 0.95 * u * u, i === 8 ? 0.04 : 0.018, 3); }
  }
}
