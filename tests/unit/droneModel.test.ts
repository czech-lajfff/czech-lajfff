import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createDroneState, stepDrone, type DroneInput } from '../../src/vehicles/droneModel';
const input: DroneInput = { forward: 0, right: 0, vertical: 0, yaw: 0, wind: { x: 0, y: 0, z: 0 } };
function run(seconds: number, rate: number, controls: DroneInput, start = createDroneState({ x: 0, y: 10, z: 0 })) { let s = start; for (let i = 0; i < seconds * rate; i++) s = stepDrone(s, controls, 1 / rate); return s; }
describe('stabilizovaný dron', () => {
  it('visí bez větru i s kompenzovatelným větrem', () => { for (const x of [0, 4]) { const s = run(10, 30, { ...input, wind: { x, y: 0, z: 0 } });
    expect(Math.abs(s.position.x)).toBeLessThan(0.1);
    expect(s.position.y).toBe(10); } });
  it('po uvolnění dojíždí a zastaví', () => { const moving = run(3, 30, { ...input, forward: 1 }); const coast = run(1, 30, input, moving); const stopped = run(12, 30, input, moving);
    expect(coast.position.z).toBeGreaterThan(moving.position.z);
    expect(Math.abs(stopped.velocity.z)).toBeLessThan(0.1); });
  it('omezuje rychlost, náklon i stoupání a klesání', () => { const up = run(10, 30, { ...input, forward: 1, right: 1, vertical: 1 });
    expect(Math.hypot(up.velocity.x, up.velocity.z)).toBeLessThanOrEqual(8.00001);
    expect(up.velocity.y).toBeCloseTo(3);
    expect(Math.abs(up.roll)).toBeLessThanOrEqual(Math.PI / 6); const down = run(3, 30, { ...input, vertical: -1 });
    expect(down.velocity.y).toBeCloseTo(-2); });
  it('silný vítr dron odnese', () => { expect(run(5, 30, { ...input, wind: { x: 30, y: 0, z: 0 } }).position.x).toBeGreaterThan(1); });
  it('stejně reaguje na 30 a 120 kroků za sekundu', () => { const a = run(4, 30, { ...input, forward: 1, yaw: 0.5 }), b = run(4, 120, { ...input, forward: 1, yaw: 0.5 });
    expect(a.position.x).toBeCloseTo(b.position.x, 6);
    expect(a.position.z).toBeCloseTo(b.position.z, 6); });
  it('zvládá nulový i dlouhý krok', () => { for (const dt of [0, 100]) { const s = stepDrone(createDroneState({ x: 0, y: 10, z: 0 }), input, dt);
    expect(Object.values(s.position).every(Number.isFinite)).toBe(true); } });
});

describe('regrese brzdění', () => {
  it('po uvolnění se nevrací zpět o více než 0,3 m', () => {
    const moving = run(3, 30, { ...input, forward: 1 });
    let state = moving;
    let maximum = state.position.z;
    for (let i = 0; i < 600; i++) {
      state = stepDrone(state, input, 1 / 30);
      maximum = Math.max(maximum, state.position.z);
      expect(state.position.z).toBeGreaterThanOrEqual(maximum - 0.3);
    }
  });
  it('omezí změnu náklonu za krok', () => {
    let state = createDroneState({ x: 0, y: 10, z: 0 });
    for (let i = 0; i < 60; i++) {
      const next = stepDrone(state, { ...input, forward: i < 30 ? 1 : -1 }, 1 / 30);
      expect(Math.abs(next.pitch - state.pitch)).toBeLessThanOrEqual(Math.PI / 18 + 1e-8);
      state = next;
    }
  });
});

it('maps right and yaw right on a rear camera and tilts into acceleration', () => {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 10, -5); camera.lookAt(0, 10, 0); camera.updateMatrixWorld();
  const right = run(1, 30, { ...input, right: 1 });
  expect(new THREE.Vector3(right.position.x, 10, right.position.z).project(camera).x).toBeGreaterThan(0);
  const forward = run(1, 30, { ...input, forward: 1 });
  const nose = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(forward.pitch, forward.yaw, forward.roll, 'YXZ'));
  expect(nose.y).toBeLessThan(0);
  const wing = new THREE.Vector3(-1, 0, 0).applyEuler(new THREE.Euler(right.pitch, right.yaw, right.roll, 'YXZ'));
  expect(wing.y).toBeLessThan(0);
  const turn = run(1, 30, { ...input, yaw: 1 });
  const heading = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(0, turn.yaw, 0));
  expect(heading.x).toBeLessThan(0);
});
