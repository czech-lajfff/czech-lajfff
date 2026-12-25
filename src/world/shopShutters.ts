import * as THREE from 'three';
import type { ShopFront } from './lampLight';

export interface ShopShutterTarget extends ShopFront {
  id: string;
  x: number;
  z: number;
}

export const shopShutterUniforms = {
  uShopShutterLine: { value: new THREE.Vector4(0, 0, 0, 0) },
  uShopShutterOn: { value: 0 },
  uShopShutterDrop: { value: 0 },
};

let active: { id: string; startedAt: number; until: number } | null = null;

/** Stable identity from the anonymous, map-derived frontage; no business names or brands are retained. */
export function shopShutterTarget(front: ShopFront): ShopShutterTarget {
  const ax = Math.round(front.ax * 10), az = Math.round(front.az * 10);
  const bx = Math.round(front.bx * 10), bz = Math.round(front.bz * 10);
  const aFirst = ax < bx || (ax === bx && az <= bz);
  const [x0, z0, x1, z1] = aFirst ? [ax, az, bx, bz] : [bx, bz, ax, az];
  return {
    ...front,
    id: `shop:${x0},${z0}:${x1},${z1}`,
    x: (front.ax + front.bx) / 2,
    z: (front.az + front.bz) / 2,
  };
}

/** Draw a closed, generic metal shutter over one shopfront, only in the precompiled night variant. */
export function setShopShutter(target: ShopShutterTarget, now: number, duration: number): boolean {
  if (!Number.isFinite(now) || !Number.isFinite(duration) || duration <= 0 || (active && active.until > now)) return false;
  shopShutterUniforms.uShopShutterLine.value.set(target.ax, target.az, target.bx, target.bz);
  shopShutterUniforms.uShopShutterOn.value = 1;
  shopShutterUniforms.uShopShutterDrop.value = 0;
  active = { id: target.id, startedAt: now, until: now + duration };
  return true;
}

export function shopShutterRemaining(now: number): number { return active ? Math.max(0, active.until - now) : 0; }
export function shopShutterIsActive(id: string, now: number): boolean { return !!active && active.id === id && active.until > now; }

export function updateShopShutter(now: number): void {
  if (active && active.until <= now) {
    active = null;
    shopShutterUniforms.uShopShutterOn.value = 0;
    shopShutterUniforms.uShopShutterDrop.value = 0;
  } else if (active) {
    const travel = 2.4;
    const rise = Math.max(0, Math.min(1, (now - active.startedAt) / travel));
    const fall = Math.max(0, Math.min(1, (active.until - now) / travel));
    shopShutterUniforms.uShopShutterDrop.value = Math.min(rise, fall);
  }
}
