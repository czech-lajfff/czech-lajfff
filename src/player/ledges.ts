import type { Collision, GripEdge } from '../world/Collision';

const REACH = 0.75;
const HAND_HEIGHT = 1.95;
const OFFSET = 0.36;

export interface Grip {
  seg: GripEdge;
  top: number;
  /** Normála míří od hrany k visící postavě. */
  nx: number; nz: number;
  x: number; z: number; y: number;
}

/** První stěna v dosahu blokuje i hranu za ní. Pořadí konců úseku nehraje roli. */
export function findGrip(segs: readonly GripEdge[], x: number, y: number, z: number, heading: number): Grip | null {
  const dx = Math.sin(heading), dz = Math.cos(heading);
  let nearest = Infinity, grip: Grip | null = null;
  for (const seg of segs) {
    if (seg.base > y + HAND_HEIGHT) continue;
    const ex = seg.bx - seg.ax, ez = seg.bz - seg.az, det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-6) continue;
    const ax = seg.ax - x, az = seg.az - z;
    const t = (ax * ez - az * ex) / det, u = (ax * dz - az * dx) / det;
    if (t < 0 || t > REACH || t >= nearest || u < 0 || u > 1) continue;
    const top = seg.top + ((seg.topB ?? seg.top) - seg.top) * u;
    if (top <= y + 0.12) continue;
    nearest = t;
    grip = null;
    const len = Math.hypot(ex, ez);
    if (top - y > HAND_HEIGHT || Math.abs(det) / len < 0.45) continue;
    const k = Math.sign(det) / len, nx = -ez * k, nz = ex * k;
    grip = { seg, top, nx, nz, x: x + dx * t + OFFSET * nx, z: z + dz * t + OFFSET * nz,
      y: Math.max(y, top - 1.8) };
  }
  return grip;
}

export function probeGrip(c: Collision, x: number, y: number, z: number, heading: number) {
  const g = findGrip(c.gripSegmentsNear(x, z, REACH), x, y, z, heading);
  if (!g || c.resolve(g.x, g.z, 0.35, g.y).hit || c.groundAt(g.x, g.z, g.y).y >= g.y) return null;
  return g;
}

/** Jen po téže nebo navazující souběžné hraně, nikdy skok přes roh či mezeru. */
export function slideGrip(c: Collision, g: Grip, distance: number) {
  // kladná vzdálenost = doprava z pohledu visící postavy (čelem proti normále)
  const x = g.x + g.nz * distance, z = g.z - g.nx * distance;
  const next = probeGrip(c, x, g.y, z, Math.atan2(-g.nx, -g.nz));
  if (!next || Math.abs(next.top - g.top) > 0.03 || Math.abs(next.x-x) + Math.abs(next.z-z) > 1e-5) return null;
  if (next.seg !== g.seg) {
    const a = next.seg, b = g.seg;
    if (Math.min(Math.hypot(a.ax-b.ax, a.az-b.az), Math.hypot(a.ax-b.bx, a.az-b.bz),
      Math.hypot(a.bx-b.ax, a.bz-b.az), Math.hypot(a.bx-b.bx, a.bz-b.bz)) > 0.001) return null;
  }
  return { ...next, y: g.y + next.top - g.top };
}
