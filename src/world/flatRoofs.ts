import { pointInRing, ringArea } from '../core/util';
import type { BuildingClass } from './buildingClass';

export const FLAT_COVER = { gravel: 5010, membrane: 5011 } as const;
export type FlatBox = { x: number; y: number; z: number; yaw: number; w: number; h: number; d: number; color: number };

export function flatCover(kind: BuildingClass, shape: string): keyof typeof FLAT_COVER | undefined {
  if (shape !== 'flat' || kind === 'historic') return;
  return kind === 'office' || kind === 'interwar' ? 'gravel' : 'membrane';
}

/** Atiku kreslíme jen u nepříliš členitých obrysů. Technologie se musí i s rezervou
 * vejít na střechu: těžiště vrcholů samo o sobě u konkávního půdorysu nestačí. */
export function flatBoxes(p: ArrayLike<number>, y: number, kind: BuildingClass): FlatBox[] {
  const boxes: FlatBox[] = [];
  if (kind === 'historic' || p.length < 6 || p.length > 32) return boxes;
  const sign = Math.sign(ringArea(p));
  let x = 0, z = 0, yaw = 0, longest = 0;
  const box = (x: number, height: number, z: number, yaw: number, w: number, h: number, d: number, color: number) =>
    boxes.push({ x, y: y + height, z, yaw, w, h, d, color });
  for (let i = 0; i < p.length; i += 2) {
    const j = (i+2) % p.length, dx = p[j]-p[i], dz = p[j+1]-p[i+1], len = Math.hypot(dx,dz);
    x += p[i]; z += p[i+1];
    if (len < 0.4) continue;
    const angle = -Math.atan2(dz,dx);
    if (len > longest) { longest = len; yaw = angle; }
    box((p[i]+p[j])/2 - sign*dz/len*0.12, 0.20, (p[i+1]+p[j+1])/2 + sign*dx/len*0.12,
      angle, len, 0.40, 0.24, 0xa39e95);
  }
  x /= p.length/2; z /= p.length/2;
  if (kind === 'interwar' || !pointInRing(x,z,p)) return boxes;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i+2)%p.length, dx = p[j]-p[i], dz = p[j+1]-p[i+1];
    const t = Math.max(0,Math.min(1, ((x-p[i])*dx+(z-p[i+1])*dz)/(dx*dx+dz*dz || 1)));
    if (Math.hypot(x-p[i]-t*dx,z-p[i+1]-t*dz) < 3.2) return boxes;
  }
  if (kind === 'panel') {
    box(x,1.05,z,yaw,4.2,2.1,3,0xb7b0a5); // výtahová strojovna s oplechováním
    box(x,2.19,z,yaw,4.45,0.18,3.25,0x646764);
    box(x,3.4,z,yaw,0.08,2.4,0.08,0x6a6d70);
    box(x,4.4,z,yaw,1.4,0.08,0.08,0x787c80);
  } else {
    box(x,0.15,z,yaw,3.8,0.3,1.8,0x626664);
    box(x,0.87,z,yaw,4.2,1.14,2,0xb3bcba);
    // Tmavá nasávací mřížka na čele jednotky.
    box(x+Math.cos(yaw)*2.11,0.88,z-Math.sin(yaw)*2.11,yaw,0.04,0.76,1.62,0x4f5b5c);
  }
  return boxes;
}
