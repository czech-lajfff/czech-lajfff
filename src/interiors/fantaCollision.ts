import { InteriorCollision } from './InteriorCollision';
import { FANTA_DEPTH, FANTA_EDGES, FANTA_FRONT, FANTA_FURNITURE, FANTA_VOID, FANTA_WIDTH } from './fantaPlan';

/** Stěny jsou konvexní půlelipsa; zábradlí otvoru ve dvoraně drží hráče nahoře. */
export class FantaCollision extends InteriorCollision {
  constructor() {
    super({ x0: -FANTA_WIDTH / 2, x1: FANTA_WIDTH / 2, z0: FANTA_FRONT - FANTA_DEPTH, z1: FANTA_FRONT }, FANTA_FURNITURE);
  }

  override resolve(x: number, z: number, r: number, y: number, h = 1.8) {
    const out = super.resolve(x, z, r, y, h);
    // Dva průchody i pro rohy, kde se stýkají dvě stěny.
    for (let pass = 0; pass < 2; pass++) for (const e of FANTA_EDGES) {
      const d = (out.x - e.x) * e.nx + (out.z - e.z) * e.nz;
      if (d >= r) continue;
      out.x += (r - d) * e.nx;
      out.z += (r - d) * e.nz;
      out.hit = true;
    }
    const v = FANTA_VOID, rx = v.rx + r, rz = v.rz + r;
    const dx = (out.x - v.x) / rx, dz = (out.z - v.z) / rz, len = Math.hypot(dx, dz);
    if (len < 1) {
      out.x = v.x + (len ? dx * rx / len : rx);
      out.z = v.z + (len ? dz * rz / len : 0);
      out.hit = true;
    }
    return out;
  }

  override rayDistance(x0: number, z0: number, x1: number, z1: number, _y: number): number {
    const dx = x1 - x0, dz = z1 - z0;
    let t = 1;
    for (const e of FANTA_EDGES) {
      const v = dx * e.nx + dz * e.nz;
      if (v < 0) t = Math.min(t, (.3 - (x0 - e.x) * e.nx - (z0 - e.z) * e.nz) / v);
    }
    return Math.max(0, t) * Math.hypot(dx, dz);
  }
}
