import type { Collision } from '../world/Collision';

export interface Box { x0: number; z0: number; x1: number; z1: number }

/** Kolize interiéru: obdélník místnosti + nábytek (AABB). Stejné rozhraní jako Collision. */
export class InteriorCollision implements Pick<Collision, 'rayDistance' | 'rayDistance3d'> {
  constructor(public room: Box, public boxes: Box[], private cameraWalls: Box[] = []) {}
  resolve(x: number, z: number, r: number, _y: number, _h = 1.8) {
    let hit = false;
    const R = this.room;
    if (x < R.x0 + r) { x = R.x0 + r; hit = true; }
    if (x > R.x1 - r) { x = R.x1 - r; hit = true; }
    if (z < R.z0 + r) { z = R.z0 + r; hit = true; }
    if (z > R.z1 - r) { z = R.z1 - r; hit = true; }
    for (const b of this.boxes) {
      const cx = Math.max(b.x0, Math.min(x, b.x1)), cz = Math.max(b.z0, Math.min(z, b.z1));
      const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
      if (d < r) {
        hit = true;
        if (d < 1e-4) { x = b.x1 + r; continue; }
        x = cx + (dx / d) * r; z = cz + (dz / d) * r;
      }
    }
    return { x, z, hit, nx: 0, nz: 0 };
  }
  groundAt(_x: number, _z: number, _y?: number) { return { y: 0, water: false, bridge: false }; }
  // Místnosti nemají venkovní římsy ani podhledy z dlaždic. Skok má volnou dráhu.
  climbTarget() { return null; }
  gripSegmentsNear(): never[] { return []; }
  limitAscent(_x: number, _z: number, _from: number, to: number) { return to; }
  rayDistance(x0: number, z0: number, x1: number, z1: number, _y: number): number {
    // kamera uvnitř místnosti
    const R = this.room;
    let t = 1;
    const dx = x1 - x0, dz = z1 - z0;
    if (dx < 0) t = Math.min(t, (R.x0 + 0.3 - x0) / dx); if (dx > 0) t = Math.min(t, (R.x1 - 0.3 - x0) / dx);
    if (dz < 0) t = Math.min(t, (R.z0 + 0.3 - z0) / dz); if (dz > 0) t = Math.min(t, (R.z1 - 0.3 - z0) / dz);
    // Průsečík úsečky s půdorysem příčky; kamera nesmí koukat ze sousedního bytu.
    for (const b of this.cameraWalls) {
      let lo = 0, hi = t;
      for (const [v, dv, min, max] of [[x0,dx,b.x0,b.x1],[z0,dz,b.z0,b.z1]]) {
        if (dv === 0) { if (v < min || v > max) hi = -1; continue; }
        const a = (min-v)/dv, c = (max-v)/dv;
        lo = Math.max(lo, Math.min(a,c)); hi = Math.min(hi, Math.max(a,c));
      }
      if (lo <= hi) t = lo;
    }
    return Math.max(0, t) * Math.hypot(dx, dz);
  }
  /** Paprsek kamery (`CameraRig`): stěny místnosti sahají od podlahy ke stropu, rozhoduje proto půdorys. */
  rayDistance3d(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
    const flat = Math.hypot(x1 - x0, z1 - z0);
    if (flat < 1e-4) return null;
    const hit = this.rayDistance(x0, z0, x1, z1, y0);
    return hit < flat - 1e-6 ? hit / flat * Math.hypot(flat, y1 - y0) : null;
  }
}
