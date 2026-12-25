import { expect, it } from 'vitest';
import * as THREE from 'three';
import { TrafficRender } from '../../src/roads/TrafficRender';
import { parkedGap } from '../../src/roads/trafficLogic';

it('97 vozidlových a 105 chodeckých návěstidel se vejde do původních dvou dávek', () => {
  const r = new TrafficRender();
  const signals = Array.from({ length: 105 }, (_, i) => ({ x: i, z: 0, h: 0, ctrl: 0, group: 0 as const, s: 0, forward: true, u0: 0, u1: 1, node: 1, edge: i }));
  r.placeSignals(signals.slice(0, 97), () => 0);
  r.placePedSignals(signals, () => 0);
  r.writeLamps(() => 'red');
  for (const [name, count] of [['traffic-signals', 97], ['traffic-lights', 202]] as const) {
    const mesh = r.group.getObjectByName(name) as THREE.InstancedMesh;
    expect(mesh.count).toBe(count);
    expect(mesh.instanceMatrix.count).toBeGreaterThanOrEqual(count);
  }
  const lamps = r.group.getObjectByName('traffic-lights') as THREE.InstancedMesh;
  const version = lamps.instanceMatrix.version;
  r.writeLamps(() => 'red');
  expect(lamps.instanceMatrix.version).toBe(version);
  r.writeLamps(() => 'green');
  expect(lamps.instanceMatrix.version).toBeGreaterThan(version);
  r.placeSignals([], () => 0);
  r.writeLamps(() => 'green');
  expect(lamps.count).toBe(105);

});

it('rozpozná odstavený vůz napříč pruhem, nikoli na krajnici či pod vozovkou', () => {
  const c = { x: 0, y: 0, z: 0, len: 4 };
  const gap = (x: number, y: number, h: number) => parkedGap(c, { x, y, z: 15 }, h, 5, 2, 0, 1);
  expect(gap(0, 0, 0)).toBe(10.5);
  expect(gap(3, 0, 0)).toBe(Infinity);
  expect(gap(3, 0, Math.PI / 2)).toBe(12);
  expect(gap(0, -6, 0)).toBe(Infinity);
});
