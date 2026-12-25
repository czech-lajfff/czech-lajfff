import { expect, it } from 'vitest';
import { LampRush, rushBudget } from '../../src/city/lampRush';
import { StreetLamps } from '../../src/city/StreetLamps';
import type { RoadRec } from '../../src/data/types';
import type { Collision } from '../../src/world/Collision';

const lamps = (pending: number, near: boolean) => ({ pending, missingNear: () => near });

it('po skoku mají lampy přednost jen krátce a jen dokud chybějí', () => {
  const rush = new LampRush();
  rush.update({ x: 0, z: 0 }, 0, lamps(0, false));
  expect(rush.update({ x: 1, z: 0 }, 20_000, lamps(3, true))).toBeNull(); // chůze
  expect(rush.update({ x: 60, z: 0 }, 20_016, lamps(3, true))).toBeNull(); // letadlo při dlouhém snímku
  expect(rush.update({ x: 900, z: 0 }, 20_032, lamps(3, true))).toBe('near');
  expect(rush.update({ x: 900, z: 0 }, 20_048, lamps(3, false))).toBe('rest');
  expect(rush.update({ x: 900, z: 0 }, 20_064, lamps(0, false))).toBeNull();
  expect(rush.update({ x: 900, z: 0 }, 20_080, lamps(1, true))).toBe('near'); // dlaždice přišla později
  expect(rush.update({ x: 900, z: 0 }, 28_100, lamps(1, true))).toBeNull();
});

it('delší rozpočet dostanou jen dlaždice u hráče', () => {
  expect(rushBudget('near', 0.5, false)).toBe(5);
  expect(rushBudget('near', 7, false)).toBe(7);
  expect(rushBudget('near', 0.5, true)).toBe(12);
  expect(rushBudget('rest', 7, false)).toBe(2);
  expect(rushBudget('rest', 0.5, true)).toBe(0.5);
});

it('dlaždice u hráče dostane lampy první a výsledné rozmístění zůstane stejné', () => {
  const collision = {
    terrain: { isWater: () => false, isPortalCut: () => false, heightAt: () => 0 },
    rayDistance: () => Infinity, resolve: () => ({ hit: false }), standAt: () => 0, groundAt: () => ({ y: 0 }),
    addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
  } as unknown as Collision;
  const keys = [0, 1, 2, 3].map((i) => `${i},0`);
  const road = (i: number) => [{ id: 2 * i + 2, t: 'residential', w: 6, p: Float32Array.of(i * 500 + 2, 3, i * 500 + 498, 3) }] as RoadRec[];
  const parking = Float32Array.from(keys.flatMap((_, i) => [i * 500 + 16, -0.6, 0, i * 500 + 484, 6.6, 0]));
  const run = (at?: { x: number; z: number }) => {
    const made = new StreetLamps(collision, () => parking);
    keys.forEach((key, i) => made.addChunk(key, road(i), []));
    const order: string[] = [];
    if (at) expect(made.missingNear(at)).toBe(true);
    for (let i = 0; made.pending && i < 10_000; i++) {
      const revision = made.layoutRevision, lit = keys.filter((key) => made.laidOut(key)).length;
      made.pump(0, at);
      // body ulic z výšky (UltraFarLamps) podle revize poznají, že dlaždice má skutečné lampy, i předběžně zveřejněné
      if (keys.filter((key) => made.laidOut(key)).length > lit) expect(made.layoutRevision).toBeGreaterThan(revision);
      for (const key of keys) if (made['chunks'].get(key)!.lamps && !order.includes(key)) order.push(key);
      if (at && order.length === 1) expect(made.missingNear(at)).toBe(false);
    }
    expect(made.pending).toBe(0);
    return { order, lamps: keys.map((key) => made['chunks'].get(key)!.lamps) };
  };
  const plain = run(), near = run({ x: 1750, z: 0 });
  expect(near.order[0]).toBe('3,0');
  expect(near.lamps).toEqual(plain.lamps);
});
