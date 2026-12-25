// Blízká rovina kamery: ve voze z očí hráče 0,1 m (soused na vedlejším sedadle), jinde běžných 0,3 m, v letadle 1 m.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { AirportSystem } from '../../src/airport/AirportSystem';
import { CABIN_NEAR } from '../../src/airport/viewNear';

const near = (o: { mode?: string; seat?: boolean; eyes?: boolean; hands?: boolean; plane?: boolean; y?: number; away?: number }): number => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 5000);
  camera.position.y = o.y ?? 2;
  // sedadlo na konci dlouhé soupravy: oči 14 m od středu vozu
  const target = camera.position.clone().add(new THREE.Vector3(o.away ?? 0, -2, 14)), firstPersonOffset = new THREE.Vector3(0, 2, -14);
  AirportSystem.prototype.adjustView.call({
    region: { state: 'idle' }, vehicles: { current: o.plane ? { kind: 'plane' } : null, pilotNear: () => null },
    ctx: { player: { mode: o.mode ?? 'foot', pos: camera.position, avatar: { firstPersonArms: !!o.hands } }, rig: { firstPersonSeat: !!o.seat, fromEyes: !!o.eyes, target, firstPersonOffset } },
  } as never, new THREE.Fog('#fff', 300, 1400), camera);
  // projekce se musí přepočítat zároveň s rovinou
  expect(camera.projectionMatrix.elements[14]).toBeCloseTo(-2 * camera.far * camera.near / (camera.far - camera.near), 6);
  return camera.near;
};

it('ze sedadla MHD je blízká rovina 0,1 m, při pohledu zvenku a v krátkém záběru 0,3 m', () => {
  expect(near({ mode: 'transit', seat: true, eyes: true })).toBe(CABIN_NEAR);
  expect(near({ mode: 'transit' })).toBe(0.3);
  expect(near({ mode: 'transit', seat: true })).toBe(0.3);
});

it('pěšky z první osoby zůstává 0,3 m, v kabině Ultra platí 0,1 m a v letadle 1 m', () => {
  expect(near({ eyes: true })).toBe(0.3);
  expect(near({ mode: 'vehicle', seat: true, eyes: true })).toBe(0.3);
  expect(near({ mode: 'vehicle', hands: true })).toBe(CABIN_NEAR);
  expect(near({ plane: true })).toBe(1);
  expect(near({ mode: 'transit', seat: true, eyes: true, y: 400 })).toBe(CABIN_NEAR);
});

it('volná kamera, která ze sedadla nebo z kabiny odletěla, už 0,1 m nemá', () => {
  for (const seat of [{ mode: 'transit', seat: true, eyes: true }, { mode: 'vehicle', hands: true }]) {
    expect(near({ ...seat, away: 1 })).toBe(CABIN_NEAR);
    expect(near({ ...seat, away: 40 })).toBe(0.3);
    expect(near({ ...seat, away: 180, y: 400 })).toBe(1);
  }
});
