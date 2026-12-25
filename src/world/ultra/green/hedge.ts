// Živý plot Ultra: dvoumetrový díl ze zastřižených větviček se stejnou texturou, světlem a obdobím jako stromy. Díl má
// výšku 1 a šířku podle plotu 1 m vysokého (planting.ts); skutečný úsek se z dílů poskládá a natáhne maticí.
import type { TreeKind } from '../../treeKinds';
import { mulberry32 } from '../../../core/util';
import type { Branch, Skeleton, Twig } from './treeGrow';

export const HEDGE_KINDS: TreeKind[] = ['plot', 'plot_zeleny'];
/** polovina šířky dílu (z) a jeho délky (x) v metrech */
export const HEDGE_HALF = 0.44, HEDGE_LENGTH = 1;

/** větviček na povrchu, uvnitř a jejich délka (m) */
const SKIN = 150, CORE = 44, TWIG = 0.34;

export function growHedge(kind: TreeKind, variant = 0): Skeleton {
  const rnd = mulberry32(HEDGE_KINDS.indexOf(kind) * 311 + variant * 71 + 19), twigs: Twig[] = [], branches: Branch[] = [];
  const add = (x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, out: number) => {
    const l = Math.hypot(dx, dy, dz) || 1;
    twigs.push({ x, y, z, dx: dx / l, dy: dy / l, dz: dz / l, len, droop: 0, out });
  };
  const W = HEDGE_HALF, side = 1, top = W * 2, around = side * 2 + top;
  for (let i = 0; i < SKIN; i++) {
    // rovnoměrně po obvodu i po délce, úrovně modelu vynechávají větvičky podle pořadí
    const t = ((i * 0.75488 + rnd() * 0.02) % 1) * around, x = (((i * 0.56984) % 1) * 2 - 1) * HEDGE_LENGTH, jx = (rnd() - 0.5) * 1.5, len = TWIG * (0.8 + rnd() * 0.4), deep = 0.2 + rnd() * 0.06;
    if (t < side * 2) {
      const s = t < side ? 1 : -1, y = 0.03 + (t % side) * 0.86;
      add(x, y, s * (W - deep), jx, 0.75 + rnd() * 0.5, s * (0.9 + rnd() * 0.5), len, 0.72 + 0.28 * rnd());
    } else {
      const z = t - side * 2 - W;
      add(x, 1 - deep - 0.06, z * 0.88, jx * 0.8, 1.1, z * 0.9 + (rnd() - 0.5) * 0.9, len, 0.85 + 0.15 * rnd());
    }
  }
  // tmavý vnitřek, aby zastřiženou stěnou nebylo vidět skrz
  for (let i = 0; i < CORE; i++) add((((i * 0.61803) % 1) * 2 - 1) * HEDGE_LENGTH, rnd() * 0.62, (rnd() - 0.5) * W * 0.7, (rnd() - 0.5) * 2, 0.7, (rnd() - 0.5) * 0.8, TWIG * 1.15, 0.12 * rnd());
  for (let i = 0; i < 6; i++) {
    const x = ((i + 0.5) / 3 - 1) * HEDGE_LENGTH + (rnd() - 0.5) * 0.12, z = (rnd() - 0.5) * 0.12, phase = rnd();
    let px = x, pz = z;
    const p = i ? [x, 0, z, 0.016, x, 0.2, z, 0.014] : [x, 0, z, 0.03, x, 0.2, z, 0.028, x, 0.4, z, 0.024];
    for (const y of [0.45, 0.63, 0.8]) { px += (rnd() - 0.5) * 0.14; pz += (rnd() - 0.5) * 0.2; p.push(px, y, pz, 0.014 - y * 0.01); }
    branches.push({ p, from: 0, phase });
    for (const s of [-1, 1]) branches.push({ p: [x, 0.16 + rnd() * 0.12, z, 0.009, x + s * 0.12, 0.4, z + s * 0.12, 0.007, x + s * 0.2, 0.72, z + s * 0.24, 0.004], from: 0.2, phase: rnd() });
  }
  return { branches, twigs };
}

/** dílů na úsek plotu s polovinou délky `half` (m) */
export const hedgeParts = (half: number): number => Math.max(1, Math.round(half / HEDGE_LENGTH));
