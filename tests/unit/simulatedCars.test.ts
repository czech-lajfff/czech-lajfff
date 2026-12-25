// Vozy bez hráče, které posouvá simulace (soupeř závodu, taxík ve frontě): v Ultra v noci svítí a kola se točí.
import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { CarLamps } from '../../src/vehicles/ultra/UltraCars';
import { drawnSurface } from '../../src/roads/drawnSurface';
import { BeaconGlow } from '../../src/vehicles/beaconGlow';
import { beaconY } from '../../src/vehicles/beacons';

const drawn = vi.hoisted(() => ({ cars: [] as { seed: number; roll: number; lamps?: Record<string, number> }[] }));
vi.mock('../../src/vehicles/carUltra', async (original) => {
  const source = { begin() { drawn.cars.length = 0; }, end() {}, add(_b: string, _m: unknown, _p: unknown, _d: number, seed: number, roll: number, _s: number, _c: unknown, lamps?: CarLamps) {
    drawn.cars.push({ seed, roll, lamps: lamps && { ...lamps } as unknown as Record<string, number> }); return true; } };
  const cars = { frame() {}, has: () => true, source: () => source, work: { register() {} } };
  return { ...await original<object>(), ultraCars: () => cars };
});
const { Vehicle, VehicleManager } = await import('../../src/vehicles/Vehicles');
afterEach(() => { drawn.cars.length = 0; });

function street(night: number) {
  const car = (x: number) => new Vehicle('car', x, 0, 0, '#888888', true, 'sedan');
  const cars = [car(0), car(3), car(6)], m = Object.create(VehicleManager.prototype);
  Object.assign(m, { vehicles: cars, current: null, ctx: { camera: { position: new THREE.Vector3(3, 2, -8) }, rig: { firstPerson: false } }, near: new Float64Array(64), shellCars: null, propellers: new Map(), planeLights: null, flightDisplay: null,
    parkedCars: { begin() {}, end() {}, add: () => true, addCustom: () => true, lod0: 0 }, lamps: { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 0 }, dark: () => night, lean() {}, up: new THREE.Vector3(0, 1, 0),
    tmpQ: new THREE.Quaternion(), tmpE: new THREE.Euler(), tmpV: new THREE.Vector3(), tmpPos: new THREE.Vector3(), tmpM: new THREE.Matrix4(), tmpS: new THREE.Vector3(1, 1, 1) });
  return { cars, draw: () => { m.writeParked(); return cars.map((v) => drawn.cars.find((d) => d.seed === v.plateSeed)!); } };
}

it('jedoucí vůz svítí a kola ujedou stejnou dráhu, brzdová světla jen při brzdění, odstavené auto je zhasnuté', () => {
  const { cars: [rival, , parked], draw } = street(1), r = rival.carSpec!.wheelRadius;
  expect(draw()[0].roll).toBe(0);
  rival.speed = 6;
  for (let i = 0; i < 10; i++) { rival.pos.z += 0.1; draw(); }
  let [a, , c] = draw();
  expect(a.roll).toBeCloseTo(1 / r, 5);
  expect(a.lamps).toMatchObject({ head: 1, tail: 1, brake: 0 });
  expect(c.roll).toBe(0); expect(c.lamps).toBeUndefined();
  rival.braking = true;
  expect(draw()[0].lamps).toMatchObject({ tail: 1, brake: 1 });
  rival.speed = 0; rival.braking = false;
  expect(draw()[0].lamps).toBeUndefined();
  // couvání kola vrací, přemístění je neroztočí
  rival.pos.z -= 0.5; a = draw()[0]; expect(a.roll).toBeCloseTo(0.5 / r, 5);
  rival.pos.x += 40; expect(draw()[0].roll).toBeCloseTo(0.5 / r, 5);
  // odstrčené zaparkované auto se nerozsvítí
  parked.pos.z += 0.3; expect(draw()[2].lamps).toBeUndefined();
});

it('taxík ve frontě a soupeř na startu svítí i bez rychlosti, ve dne jen denním světlem', () => {
  const night = street(1), day = street(0);
  night.cars[1].engineOn = day.cars[1].engineOn = true;
  expect(night.draw()[1].lamps).toMatchObject({ head: 1, tail: 1, brake: 0, day: 0 });
  expect(day.draw()[1].lamps).toMatchObject({ head: 0, tail: 0, day: 1 });
});

it('odstavené vozidlo se zapnutými majáky má jen majáky, běžná světla zůstanou zhasnutá', () => {
  for (const night of [0, 1]) {
    const { cars, draw } = street(night), v = cars[2];
    v.beacons = true; v.beaconTime = 0.05;
    expect(draw()[2].lamps).toMatchObject({ beacon: 1, head: 0, tail: 0, day: 0, brake: 0, power: 0, left: 0, right: 0 });
    v.beacons = false; expect(draw()[2].lamps).toBeUndefined();
  }
});

it('záře majáků odstaveného vozu sedí na karoserii posazené koly na svah, i když se silnice načte později', () => {
  let slope = 0;
  const v = new Vehicle('ambulance', 0, 0, 0, '#fff'), glow = new BeaconGlow(), m = Object.create(VehicleManager.prototype);
  Object.assign(m, { vehicles: [v], current: null, dark: () => 0, beaconGlow: glow, ctx: { player: { pos: new THREE.Vector3() }, camera: { position: new THREE.Vector3(0, 2, 9) }, collision: { groundAt: (_x: number, z: number) => ({ y: z * slope }) } } });
  v.beacons = true;
  const bar = v.carSpec!.beacon!, step = () => { v.beaconTime = 0; m.updateBeacons(0.05); return glow.lights[0].clone(); };
  const flat = step();
  expect(flat.w).toBe(1); expect(flat.z).toBeCloseTo(bar.z, 2);
  slope = 0.1; drawnSurface.version++;
  const tilted = step(), r = v.model.root;
  // předek vozu (+z) je na svahu výš, rampa se s ním zvedne a posune dozadu
  expect(tilted.y - flat.y).toBeGreaterThan(bar.z * 0.1 * 0.8); expect(tilted.z).toBeLessThan(flat.z - 0.1);
  const at = new THREE.Vector3(bar.x * 0.65, beaconY(v.carSpec!, true), bar.z).applyQuaternion(r.quaternion).add(r.position);
  expect(new THREE.Vector3(tilted.x, tilted.y, tilted.z).distanceTo(at)).toBeLessThan(1e-4);
});
