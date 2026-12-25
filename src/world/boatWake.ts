// Poslední polohy zádi ve světě: živý konec a šest uzlů po 1,2 s.
// Stejné uzly čte voda i blízká plavidla, bez rastrování a nahrávání textur.
import * as THREE from 'three';
import type { Car } from '../transit/Transit';
import type { Vehicle } from '../vehicles/Vehicles';

export const WAKE_POINTS = 7;
const STEP = 1.2, LIFE = 6;
// Úzký kajak vodu skoro nezčeří, pěnu dělá list pádla; široký raft o něco víc.
const KAYAK_WAKE = 0.1, RAFT_WAKE = 0.18, SUP_WAKE = 0.12;

export class WakeTrail {
  // x, z, stáří a rychlost při průjezdu; záporná rychlost značí volný uzel.
  readonly points = Array.from({ length: WAKE_POINTS }, () => new THREE.Vector4(0, 0, LIFE, -1));
  readonly bounds = new THREE.Vector4(1e6, 1e6, -1e6, -1e6);
  private elapsed = STEP;
  private source: object | null = null;

  /** `size` = jak velkou brázdu trup dělá proti motorové lodi (zmenší pěnu, vlny i rozestup ramen). */
  update(dt: number, source: object | null, x: number, z: number, heading: number, speed: number, stern: number, size = 1) {
    const moving = source !== null && Math.abs(speed) > 0.35;
    if (!moving && this.bounds.x > this.bounds.z) return;
    const p = this.points;
    for (const v of p) v.z = Math.min(LIFE, v.z + dt);
    this.elapsed += dt;
    if (moving) {
      x -= Math.sin(heading) * Math.sign(speed) * stern;
      z -= Math.cos(heading) * Math.sign(speed) * stern;
      if (source !== this.source || p[0].z >= LIFE || Math.hypot(x - p[0].x, z - p[0].y) > 18) {
        for (const v of p) v.w = -1;
        p[0].set(x, z, 0, Math.abs(speed) * size);
        this.elapsed = STEP;
      }
      this.source = source;
      if (this.elapsed >= STEP) {
        for (let i = p.length - 1; i > 0; i--) p[i].copy(p[i - 1]);
        this.elapsed %= STEP;
      }
      p[0].set(x, z, 0, Math.abs(speed) * size);
    }
    const b = this.bounds;
    b.set(1e6, 1e6, -1e6, -1e6);
    // I právě vyhaslý koncový uzel může být koncem částečně živé úsečky.
    if (p[0].z < LIFE) for (const v of p) {
      if (v.w < 0) break;
      const r = 4 + v.w * LIFE * 0.28;
      b.x = Math.min(b.x, v.x - r); b.y = Math.min(b.y, v.y - r);
      b.z = Math.max(b.z, v.x + r); b.w = Math.max(b.w, v.y + r);
    }
  }

  /** Obálka hřebene pro houpání; mimo krátkou stopu jen kontrola obdélníku. */
  strength(x: number, z: number) {
    const b = this.bounds;
    if (x < b.x || z < b.y || x > b.z || z > b.w) return 0;
    let peak = 0;
    for (let i = 1; i < WAKE_POINTS; i++) {
      const a = this.points[i - 1], c = this.points[i];
      if (c.w < 0) break;
      const dx = c.x - a.x, dz = c.y - a.y;
      const u = ((x-a.x)*dx + (z-a.y)*dz) / Math.max(0.001, dx*dx + dz*dz);
      const k = Math.max(0, Math.min(1, u));
      const end = Math.max(0, 1 - (u-k)**2 * (dx*dx + dz*dz));
      const age = a.z + k*(c.z-a.z), speed = a.w + k*(c.w-a.w);
      const d = Math.hypot(x-a.x-u*dx, z-a.y-u*dz);
      peak = Math.max(peak, end*(1-age/LIFE)*Math.min(1,speed/2.5)*Math.max(0,1-Math.abs(d-1-age*speed*0.28)/1.5));
    }
    return peak;
  }
}

export class BoatWakes {
  readonly player = new WakeTrail();
  readonly ferry = new WakeTrail();

  /** `wader` = chodec brodící se u břehu; stopu dělá, když hráč není v lodi */
  update(dt: number, boat: Vehicle | null, ferries: Car[], camera: THREE.Vector3, wader: { pos: THREE.Vector3; heading: number; speed: number } | null = null) {
    const v = boat?.spec.water ? boat : null;
    const stern = v?.kind === 'paddle' || v?.kind === 'paddleboard' ? 1.45 : v?.kind === 'kayak' ? 1.55 : v?.kind === 'rowboat' ? 1.8 : 4;
    const w = v ?? wader;
    this.player.update(dt, w, w?.pos.x ?? 0, w?.pos.z ?? 0, w?.heading ?? 0, w?.speed ?? 0, v ? stern : 0, v?.kind === 'kayak' ? (v.raft ? RAFT_WAKE : KAYAK_WAKE) : v?.kind === 'paddleboard' ? SUP_WAKE : 1);
    // Linky jsou v různých částech řeky; v dosahu detailu je nejvýš jeden přívoz.
    const f = ferries.find(c => c.mesh.visible && c.mesh.position.distanceToSquared(camera) < 400 ** 2);
    this.ferry.update(dt, f ?? null, f?.mesh.position.x ?? 0, f?.mesh.position.z ?? 0, f?.mesh.rotation.y ?? 0, f?.speed ?? 0, 4);
  }
}
