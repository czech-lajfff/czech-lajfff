import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CameraRig } from '../../src/player/CameraRig';
import { Collision } from '../../src/world/Collision';

vi.stubGlobal('matchMedia', () => ({ matches: false }));

/** Ulice s domy po obou stranách, kamera otočená napříč: zeď za ní stojí 6 m od středu vozu. */
function ride(ownLength: number, wall: boolean, ceiling?: number) {
  const terrain = { bbox: { minX: -200, minZ: -200, maxX: 200, maxZ: 200 }, heightAt: () => 5, water: { pool: () => 0, levels: [0] } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  if (wall) collision.addSegs('dum', [{ ax: -80, az: -6, bx: 80, bz: -6, base: 5, top: 23, id: 1 }]);
  if (ceiling !== undefined) {
    const ray = collision.rayDistance3d.bind(collision);
    collision.rayDistance3d = (x0, y0, z0, x1, y1, z1) => {
      const hit = ray(x0, y0, z0, x1, y1, z1);
      if (y0 >= ceiling || y1 <= ceiling) return hit;
      const up = Math.hypot(x1 - x0, y1 - y0, z1 - z0) * (ceiling - y0) / (y1 - y0);
      return hit === null ? up : Math.min(hit, up);
    };
  }
  const camera = new THREE.PerspectiveCamera(62, 0.45, 0.3, 500);
  const rig = new CameraRig(camera, { mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false } as never, collision);
  rig.motionMode = 'vehicle';
  rig.setMode(25, 1.6, false);
  rig.ownLength = ownLength;
  rig.target.set(0, 5, 0);
  rig.yaw = 0;
  rig.pitch = 0.22;
  rig.snap();
  for (let i = 0; i < 240; i++) rig.update(1 / 60);
  return camera.position.clone();
}

describe('kamera nad vlastním dlouhým vozem', () => {
  it('u zdi v úzké ulici se zvedne nad vůz', () => {
    const low = ride(0, true), lifted = ride(31, true);
    expect(low.z).toBeGreaterThan(-6.5);
    expect(lifted.z).toBeGreaterThan(-6.5);
    expect(low.y).toBeLessThan(9);
    expect(lifted.y).toBeGreaterThan(low.y + 3);
  });

  it('v otevřeném prostoru zůstává stejná', () => {
    expect(ride(31, false).distanceTo(ride(0, false))).toBeLessThan(1e-6);
  });

  it('pod stropem (nadjezd, podloubí) se nezvedá do vlastního vozu', () => {
    expect(ride(31, false, 10.6).distanceTo(ride(0, false, 10.6))).toBeLessThan(1e-6);
  });
});
