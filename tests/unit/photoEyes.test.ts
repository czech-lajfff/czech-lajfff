import * as THREE from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { CameraRig } from '../../src/player/CameraRig';
import { Player } from '../../src/player/Player';
import { Collision } from '../../src/world/Collision';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
afterAll(() => vi.unstubAllGlobals());

const terrain = { bbox: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const collision = () => new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
const input = () => ({ mouseDX: 0, mouseDY: 0, wheel: 0, uiOpen: false, active: false, axis: () => 0, isDown: () => false, pressed: () => false });
const make = (keys = input()) => {
  const rig = new CameraRig(new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 500), keys as never, collision());
  rig.yaw = 0.4; rig.motionMode = 'foot'; rig.shots = true; rig.snap(); rig.update(0);
  return rig;
};
const away = (rig: CameraRig) => Math.hypot(rig.camera.position.x - rig.target.x, rig.camera.position.z - rig.target.z);

describe('focení z očí hráče', () => {
  it('kamera jde do očí, míří vodorovně a po zavření se hned vrátí původní pohled', () => {
    const rig = make(), before = rig.camera.position.clone(), pitch = rig.pitch;
    expect(away(rig)).toBeGreaterThan(2);
    rig.photoEyes = true;
    rig.update(1 / 60);
    expect(away(rig)).toBeCloseTo(0);
    expect(rig.fromEyes).toBe(true);
    expect(rig.firstPerson).toBe(false);
    expect(rig.camera.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(0);
    rig.pitch = -0.6;
    rig.endPhoto();
    rig.update(0);
    expect(rig.pitch).toBe(pitch);
    expect(rig.camera.position.distanceTo(before)).toBeLessThan(1e-6);
    rig.pitch = 0.1;
    rig.endPhoto(); // volá se každý snímek
    expect(rig.pitch).toBe(0.1);
  });

  it('kdo se díval z očí už předtím, tomu se nezmění nic', () => {
    const rig = make();
    rig.firstPerson = true; rig.pitch = 0.3;
    rig.photoEyes = true;
    expect(rig.pitch).toBe(0.3);
    rig.pitch = -0.2;
    rig.endPhoto();
    expect(rig.pitch).toBe(-0.2);
    expect(rig.fromEyes).toBe(true);
  });

  it('nástup během focení nechá sklon na tom, kdo kameru převzal', () => {
    const rig = make();
    rig.photoEyes = true;
    rig.pitch = 0.5;
    rig.photoEyes = false;
    rig.endPhoto();
    expect(rig.pitch).toBe(0.5);
  });

  it('kolečko myši při focení nezmění odstup kamery po zavření', () => {
    const keys = input(), rig = make(keys), distance = rig.targetDistance;
    rig.photoEyes = true;
    keys.wheel = 3;
    rig.update(1 / 60);
    expect(rig.targetDistance).toBe(distance);
    rig.endPhoto();
    rig.update(1 / 60);
    expect(rig.targetDistance).toBeGreaterThan(distance);
  });

  it('krátký záběr focení nepřeruší', () => {
    const rig = make(), subject = { x: 0, y: 0, z: 0, heading: 0, half: 0 };
    rig.photoEyes = true;
    expect(rig.playShot('done', subject)).toBe(false);
    rig.endPhoto();
    expect(rig.playShot('done', subject)).toBe(true);
    rig.photoEyes = true;
    rig.update(1 / 60);
    expect(rig.shotActive).toBe(false);
    expect(rig.fromEyes).toBe(true);
  });

  it('postavu při focení neukáže ani setVisible', () => {
    const player = new Player(input() as never, collision()), { root } = player.avatar;
    player.photographing = true;
    expect(root.visible).toBe(false);
    player.setVisible(true);
    expect(root.visible).toBe(false);
    player.photographing = false;
    expect(root.visible).toBe(true);
    player.setVisible(false);
    player.photographing = true;
    player.photographing = false;
    expect(root.visible).toBe(false);
    player.avatar.dispose();
  });
});
