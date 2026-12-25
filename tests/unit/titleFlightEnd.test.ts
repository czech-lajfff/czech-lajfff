import * as THREE from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Game } from '../../src/core/Game';
import { SPAWN } from '../../src/data/startPlace.mjs';

vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
const { CameraRig } = await import('../../src/player/CameraRig');
const { playerCameraPose } = await import('../../src/ui/TitleScreen');
afterAll(() => { vi.unstubAllGlobals(); });

function scene() {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.set(-300, 200, -250);
  const input = { mouseDX: 0, mouseDY: 0, wheel: 0, endFrame() {}, isDown: () => false };
  const collision = { rayDistance3d: () => null, groundAt: () => ({ y: 0, water: false }) };
  const rig = new CameraRig(camera, input as never, collision as never);
  const player = { pos: new THREE.Vector3(), spawn(x: number, z: number) { this.pos.set(x, 0, z); } };
  return { camera, rig, game: { camera, input, rig, player, settings: { fov: 60 } } as unknown as Game };
}
const pitchOf = (q: THREE.Quaternion) => new THREE.Euler().setFromQuaternion(q, 'YXZ').x;

describe('konec úvodního přeletu', () => {
  it('nová simulace: přelet končí přesně v poloze a sklonu, s nimiž simulace začne', () => {
    const { camera, rig, game } = scene();
    const before = camera.position.clone();
    const end = playerCameraPose(game, { x: -43, z: 73, heading: SPAWN.heading, pitch: SPAWN.pitch });
    expect(camera.position.equals(before)).toBe(true);
    // totéž nastaví Game.start
    rig.yaw = SPAWN.heading;
    rig.pitch = SPAWN.pitch;
    rig.snap();
    rig.update(0);
    expect(pitchOf(end.quaternion)).toBeCloseTo(-SPAWN.pitch, 6);
    expect(end.quaternion.angleTo(camera.quaternion)).toBeLessThan(1e-6);
    expect(end.position.distanceTo(camera.position)).toBeLessThan(1e-6);
  });

  it('uložená simulace: sklon kamery přelet nemění', () => {
    const { rig, game } = scene(), pitch = rig.pitch;
    const end = playerCameraPose(game, { x: 10, z: 20, heading: 1 });
    expect(rig.pitch).toBe(pitch);
    expect(pitchOf(end.quaternion)).toBeCloseTo(-pitch, 6);
  });
});
