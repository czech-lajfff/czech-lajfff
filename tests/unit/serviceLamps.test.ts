// Služební a svozový vůz kreslí dávka: rozsvícené čočky jsou samostatná síť, vidět jen u běžícího vozu bez karoserie Ultra.
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';

const ultra = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/vehicles/carUltra', async (load) => {
  const source = { begin() {}, end() {}, add: () => true };
  const cars = { frame() {}, has: () => true, source: () => source, work: { register() {} } };
  return { ...await load<object>(), ultraCars: () => (ultra.on ? cars : null) };
});
const { Vehicle, VehicleManager } = await import('../../src/vehicles/Vehicles');

function scene(v: InstanceType<typeof Vehicle>, current: boolean, night: number, lean = 0) {
  const m = Object.create(VehicleManager.prototype), batch = { begin() {}, end() {}, add: () => true, addCustom: () => true, lod0: 0 };
  Object.assign(m, { vehicles: [v], current: current ? v : null, ctx: { camera: { position: new THREE.Vector3(0, 2, -8) }, rig: { firstPerson: false } }, near: new Float64Array(64), shellCars: null, propellers: new Map(),
    parkedCars: batch, lamps: { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 0 }, dark: () => night, up: new THREE.Vector3(0, 1, 0),
    lean: (_v: unknown, p: THREE.Vector3) => { p.y += lean; },
    tmpQ: new THREE.Quaternion(), tmpE: new THREE.Euler(), tmpV: new THREE.Vector3(), tmpPos: new THREE.Vector3(), tmpM: new THREE.Matrix4(), tmpS: new THREE.Vector3(1, 1, 1) });
  v.model.lights![0].visible = false;
  m.writeParked();
  return v.model.lights![0];
}
const kinds = {
  hasiči: () => new Vehicle('fire', 0, 0, 0, '#ffffff'), sanitka: () => new Vehicle('ambulance', 0, 0, 0, '#ffffff'), policie: () => new Vehicle('police', 0, 0, 0, '#ffffff'),
  svoz: () => new Vehicle('van', 0, 0, 0, '#dc842f', true, 'wasteTruck'), sypač: () => new Vehicle('van', 0, 0, 0, '#ffffff', false, undefined, 'salt'),
};

for (const [name, make] of Object.entries(kinds)) it(`${name}: běžící vůz svítí i bez karoserie Ultra, odstavený ne`, () => {
  ultra.on = false;
  expect(scene(make(), true, 1).visible).toBe(true);
  expect(scene(make(), false, 1).visible).toBe(false);
  const left = make(); left.engineOn = true;
  const lamps = scene(left, false, 1, 0.07), c = lamps.geometry.getAttribute('color');
  expect(lamps.visible).toBe(true);
  expect(c.getX(0)).toBe(1); // potkávací světlo
  expect(c.getX(24)).toBeCloseTo(0.53, 2); // koncové světlo
  // čočky sedí na stejně nakloněné karoserii jako dávka
  expect(left.model.root.position.y).toBeCloseTo(0.07);
});

it('osobní vůz a taxi z dávky: jedoucí v noci svítí, odstavený ani ve dne ne', () => {
  ultra.on = false;
  for (const body of ['sedan', 'van', undefined] as const) {
    const make = () => { const v = new Vehicle(body === 'van' ? 'van' : body ? 'car' : 'taxi', 0, 0, 0, '#8b1a1f', true, body); v.setDetailed(false); return v; };
    expect(scene(make(), false, 1).visible).toBe(false);
    const v = make(); v.speed = 5;
    const lamps = scene(v, false, 1, 0.07);
    expect(lamps.visible, body).toBe(true);
    expect(lamps.geometry.getAttribute('color').getX(0)).toBe(1);
    expect(v.model.root.position.y).toBeCloseTo(0.07);
    for (let o: THREE.Object3D | null = lamps; o; o = o.parent) expect(o.visible).toBe(true);
    expect(scene(v, false, 0).visible).toBe(false);
    v.setDetailed(true); expect(lamps.visible).toBe(true);
    v.setDetailed(false); expect(lamps.visible).toBe(false);
  }
});

it('v Ultra svítí čočky podrobné karoserie, náhradní síť zůstane schovaná', () => {
  ultra.on = true;
  expect(scene(kinds.hasiči(), true, 1).visible).toBe(false);
});
