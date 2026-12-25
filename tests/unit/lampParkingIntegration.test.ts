import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { Collision } from '../../src/world/Collision';
import type { RoadRec } from '../../src/data/types';
import { ParkingIndex } from '../../src/vehicles/parkingObstacles';
import { lampNeighbourKeys } from '../../src/city/lampLayout';

it('posune lampu mimo parkovací místo a vykreslí ji na uložené poloze', () => {
  const collision = {
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const road = { id: 2, t: 'residential', w: 6, p: Float32Array.of(0, 0, 32, 0) } as RoadRec;
  const base = new StreetLamps(collision);
  base.addChunk('0,0', [road], []);
  base.pump(Infinity);
  const original = base['chunks'].get('0,0')!.lamps![0];
  const parking = new Float32Array([original.x, original.z, 0]);
  const lamps = new StreetLamps(collision, key => key === '0,0' ? parking : undefined);
  lamps.addChunk('0,0', [road], []);
  lamps.pump(Infinity);
  const moved = lamps['chunks'].get('0,0')!.lamps![0];
  expect([moved.x, moved.z]).not.toEqual([original.x, original.z]);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(moved.x, 100, moved.z);
  camera.lookAt(moved.x, 0, moved.z);
  camera.updateMatrixWorld();
  lamps.update(camera);
  const matrix = new THREE.Matrix4();
  lamps['poles'][moved.style].getMatrixAt(0, matrix);
  const position = new THREE.Vector3().setFromMatrixPosition(matrix);
  expect(position.x).toBeCloseTo(moved.x);
  expect(position.z).toBeCloseTo(moved.z);
});

it('sousední dlaždice mají stejné lampy a stání v obou pořadích načtení', () => {
  const collision = {
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const roads = new Map<string, RoadRec[]>([
    ['0,0', [{ id: 2, t: 'residential', w: 6, p: Float32Array.of(460, 0, 492, 0) }]],
    ['1,0', [{ id: 4, t: 'residential', w: 6, p: Float32Array.of(510, 0, 542, 0) }]],
  ]);
  const parking = new Map([['0,0', Float32Array.of(476, -3.6, 0)], ['1,0', Float32Array.of(526, -3.6, 0)]]);
  function run(order: string[]) {
    const excluded = new Map<string, Set<string>>();
    const lamps = new StreetLamps(collision, key => parking.get(key), (key, slots) => excluded.set(key, slots));
    for (const key of order) { lamps.addChunk(key, roads.get(key)!, []); lamps.pump(Infinity); }
    lamps.pump(Infinity);
    const removed = new Set([...excluded.values()].flatMap(s => [...s]));
    return [...roads.keys()].sort().map(key => ({
      lamps: lamps['chunks'].get(key)!.lamps,
      cars: Array.from(parking.get(key)!).filter((_v, i, a) => !removed.has(`${Math.round(a[i - i % 3] * 10)},${Math.round(a[i - i % 3 + 1] * 10)}`)),
    }));
  }
  expect(run(['0,0', '1,0'])).toEqual(run(['1,0', '0,0']));
});

it('parkování bez kolizí nepřidává kroky ani nemění rozvržení mnoha lamp', () => {
  const collision = {
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const roads = [{ id: 2, t: 'residential', w: 6, p: Float32Array.of(0, 0, 1000, 0) }] as RoadRec[];
  function run(parking: boolean) {
    const distantParking = Float32Array.of(2000, 2000, 0);
    const lamps = new StreetLamps(collision, parking ? () => distantParking : undefined);
    lamps.addChunk('0,0', roads, []);
    const steps = lamps['layoutSteps']('0,0', roads, []);
    let yields = 0;
    for (;;) {
      const result = steps.next();
      if (!result.done) { yields++; continue; }
      if (!parking) return { yields, lamps: result.value };
      const parkingSteps = lamps['layoutParkingSteps']('0,0', result.value);
      const adjusted = parkingSteps.next();
      expect(adjusted.done).toBe(true);
      if (!adjusted.done) throw new Error('Úprava bez kolizí nesmí čekat na další snímek');
      return { yields, lamps: adjusted.value };
    }
  }
  const base = run(false), withParking = run(true);
  expect(base.lamps.length).toBeGreaterThan(10);
  expect(withParking).toEqual(base);
});

it('parkovací úpravy čekají na základní rozvržení dané dlaždice a sousedů', () => {
  const collision = {
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const parking = Float32Array.of(16, 3.6, 0);
  const lamps = new StreetLamps(collision, () => parking);
  const base = lamps['layoutSteps'].bind(lamps), adjust = lamps['layoutParkingSteps'].bind(lamps);
  const phases: string[] = [];
  lamps['layoutSteps'] = (...args) => { phases.push('base'); return base(...args); };
  lamps['layoutParkingSteps'] = (...args) => {
    phases.push('parking');
    for (const key of [args[0], ...lampNeighbourKeys(args[0])]) expect(lamps['queue'].has(key)).toBe(false);
    return adjust(...args);
  };
  lamps.addChunk('0,0', [{ id: 2, t: 'residential', w: 6, p: Float32Array.of(0, 0, 80, 0) }], []);
  lamps.addChunk('1,0', [{ id: 3, t: 'residential', w: 6, p: Float32Array.of(500, 0, 580, 0) }], []);
  lamps.pump(Infinity);
  expect(lamps.pending).toBe(0);
  expect(phases).toContain('parking');
});


it('nezveřejní základní polohu před dokončením parkovací fáze', () => {
  const published: { x: number; z: number }[][] = [];
  const collision = {
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: (_key: string, poles: { x: number; z: number }[]) => published.push(poles),
    removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const lamps = new StreetLamps(collision, () => Float32Array.of(16, 3.6, 0));
  lamps.addChunk('0,0', [{ id: 2, t: 'residential', w: 6, p: Float32Array.of(0, 0, 80, 0) }], []);
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => ++now);
  try {
    for (let i = 0; !lamps['chunks'].get('0,0')?.baseLamps && i < 100; i++) lamps.pump(0);
    expect(lamps['chunks'].get('0,0')?.baseLamps).toBeDefined();
    expect(published).toHaveLength(0);
    expect(lamps.pending).toBeGreaterThan(0);
  } finally { clock.mockRestore(); }
  lamps.pump(Infinity);
  expect(lamps.pending).toBe(0);
  expect(published).toHaveLength(1);
});


it('sdílené parkovací indexy dávají stejné konflikty jako společný index', () => {
  const collision = {} as Collision;
  const sources = new Map([
    ['0,0', Float32Array.of(0, 0, 0, 15, 2, 1.1)],
    ['1,0', Float32Array.of(20, 0, 0.4, 25, -2, 2.2)],
  ]);
  const lamps = new StreetLamps(collision, key => sources.get(key));
  function compare() {
    const shared = lamps['parkingViewFor']('0,0');
    const combined = new ParkingIndex([...sources.values()]);
    for (let x = -4; x <= 30; x += 2) for (let z = -6; z <= 6; z += 2) {
      expect(shared.hasConflict(x, z, .21)).toBe(combined.hasConflict(x, z, .21));
      expect(shared.conflicts(x, z, .21).sort()).toEqual(combined.conflicts(x, z, .21).sort());
      expect(shared.nearby(x, z, 8).map(s => s.key).sort()).toEqual(combined.nearby(x, z, 8).map(s => s.key).sort());
    }
  }
  compare();
  sources.set('1,0', Float32Array.of(27, 4, .8));
  compare();
});

it('dokončí parkovací fázi do 16 kroků i při postupném načítání dalších dlaždic', () => {
  const collision = {
    terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const roads = [{ id: 2, t: 'residential', w: 6, p: Float32Array.of(0, 0, 96, 0) }] as RoadRec[];
  const base = new StreetLamps(collision);
  base.addChunk('0,0', roads, []);
  base.pump(Infinity);
  const original = base['chunks'].get('0,0')!.lamps![0];
  const parking = Float32Array.of(original.x, original.z, 0);
  const make = () => new StreetLamps(collision, key => key === '0,0' ? parking : undefined);
  const expected = make();
  expected.addChunk('0,0', roads, []);
  expected.pump(Infinity);
  const expectedLamps = expected['chunks'].get('0,0')!.lamps!;
  expect([expectedLamps[0].x, expectedLamps[0].z]).not.toEqual([original.x, original.z]);

  const lamps = make();
  lamps.addChunk('0,0', roads, []);
  let now = 0, publishedAt = -1;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => ++now);
  try {
    for (let step = 1; step <= 16; step++) {
      const tx = step;
      lamps.addChunk(`${tx},0`, [{ id: 1000 + step, t: 'residential', w: 6,
        p: Float32Array.of(tx * 500, 0, tx * 500 + 32, 0) }], []);
      lamps.pump(0.3);
      if (lamps['chunks'].get('0,0')!.lamps) { publishedAt = step; break; }
    }
  } finally { clock.mockRestore(); }
  expect(publishedAt, 'dlaždice nesmí čekat na stále přibývající frontu').toBeGreaterThan(0);
  expect(publishedAt).toBeLessThanOrEqual(16);
  expect(lamps['queue'].size).toBeGreaterThan(0);
  expect(lamps['chunks'].get('0,0')!.lamps).toEqual(expectedLamps);
});
