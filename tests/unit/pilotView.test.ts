import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AirportSystem } from '../../src/airport/AirportSystem';
import { VehicleManager } from '../../src/vehicles/Vehicles';

/** pilot ve stoupavé zatáčce ve výšce, kde je letadlo pětkrát zvětšené kolem jeho očí */
function flight(firstPerson = true) {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, 0.7, 0.3, 'YXZ')), eye = new THREE.Vector3(12, 201, -7);
  const root = new THREE.Object3D(), avatar = new THREE.Object3D();
  root.position.set(11.7, 199.4, -7.4); avatar.position.set(11.9, 200.2, -7.1); avatar.scale.setScalar(1.02);
  const v = { kind: 'plane', hasShell: true, quat, pos: root.position.clone(), model: { root } };
  const rig = { firstPerson, firstPersonHeading: 0.7, fromEyes: firstPerson, firstPersonSeat: true, target: v.pos, firstPersonOffset: eye.clone().sub(v.pos) }, drawPlanes = vi.fn();
  const vehicles = Object.assign(Object.create(VehicleManager.prototype), {
    current: v, ctx: { rig, player: { avatar: { root: avatar } } }, up: new THREE.Vector3(0, 1, 0), tmpQ: new THREE.Quaternion(),
    farCabin: true, guestView: false, cabinEye: eye, drawPlanes,
  }) as VehicleManager;
  const airport = Object.assign(Object.create(AirportSystem.prototype), { region: { state: 'idle' }, vehicles, ctx: { rig, player: { mode: 'vehicle', pos: v.pos, avatar: { firstPersonArms: true } } } }) as AirportSystem;
  return { vehicles, airport, root, avatar, eye, quat, drawPlanes };
}

describe('pohled pilota a cizí kamery', () => {
  it('nastavení pohledu kameru neotočí ani po mnoha voláních', () => {
    const { airport } = flight(), camera = new THREE.PerspectiveCamera(), fog = new THREE.Fog(0, 1, 3000);
    camera.position.set(12, 201, -7); camera.rotation.set(0.2, 1, 0);
    const before = camera.quaternion.clone();
    for (let i = 0; i < 10; i++) airport.adjustView(fog, camera);
    expect(camera.quaternion.angleTo(before)).toBe(0);
  });

  it('herní kamera se nakloní s letadlem, jen když pilot kouká z očí', () => {
    const { vehicles, quat } = flight(), camera = new THREE.PerspectiveCamera();
    camera.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
    vehicles.tiltPilotView(camera);
    expect(camera.quaternion.angleTo(quat)).toBeLessThan(1e-6);
    const outside = flight(false).vehicles, still = new THREE.PerspectiveCamera();
    outside.tiltPilotView(still);
    expect(still.quaternion.angleTo(new THREE.Quaternion())).toBe(0);
    expect(outside.pilotNear(still.position)).toBeNull();
  });

  it('pro fotorežim má letadlo i pilot skutečnou velikost a po něm se zvětšení vrátí', () => {
    const { vehicles, root, avatar, eye, drawPlanes } = flight(), at = root.position.clone(), sit = avatar.position.clone();
    for (const [o, p] of [[root, at], [avatar, sit]] as const) { o.scale.multiplyScalar(5); o.position.copy(p).sub(eye).multiplyScalar(5).add(eye); }
    const zoomed = root.position.clone();
    expect(vehicles.pilotNear(eye)).toBe(0.6);
    vehicles.setGuestView(true); vehicles.setGuestView(true);
    expect(root.scale.x).toBeCloseTo(1, 9); expect(avatar.scale.x).toBeCloseTo(1.02, 9);
    expect(root.position.distanceTo(at)).toBeLessThan(1e-9); expect(avatar.position.distanceTo(sit)).toBeLessThan(1e-9);
    expect(vehicles.pilotNear(eye)).toBe(0.3); expect(drawPlanes).toHaveBeenCalledTimes(1);
    vehicles.setGuestView(false);
    expect(root.scale.x).toBeCloseTo(5, 9); expect(root.position.distanceTo(zoomed)).toBeLessThan(1e-9);
  });

  it('volná kamera má blízkou rovinu 0,3 m jen u letadla, dál 1 m', () => {
    const { vehicles, airport, eye } = flight(), camera = new THREE.PerspectiveCamera(), fog = new THREE.Fog(0, 1, 3000);
    const near = (dx: number): number => { camera.position.copy(eye); camera.position.x += dx; airport.adjustView(fog, camera); return camera.near; };
    vehicles.setGuestView(true);
    expect(near(4)).toBe(0.3); expect(near(60)).toBe(1);
    expect(vehicles.pilotNear(camera.position)).toBeNull();
    expect(near(4)).toBe(0.3);
    vehicles.setGuestView(false);
    expect(near(0)).toBe(0.1);
  });
});
