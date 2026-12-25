// Zaparkovaná auta u řeky: místa se zemí pod hladinou se vynechají, ostatní zůstanou.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { filterParkingWater, shoreRings } from '../../src/vehicles/parkingObstacles';
import { groundWaterSampler } from '../../src/world/groundWater';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);

it('vynechá místo, kde je kolo pod hladinou řeky nebo do půl metru od vody; bez vody poblíž nemění nic', () => {
  // svah klesá k východu, hladina 0, voda od x = 10; kolo je 0,8 m od osy auta
  const cars = Float32Array.of(0, 0, 0, 8.6, 0, 0, 8.8, 0, 0, 10, 0, 0, 20, 0, 0), height = (x: number) => (10 - x) * 0.2;
  const xs = (a: Float32Array) => Array.from(a).filter((_, i) => i % 3 === 0).map((v) => +v.toFixed(1));
  expect(xs(filterParkingWater(cars, [], height, () => 0))).toEqual([0, 8.6]);
  expect(filterParkingWater(cars, [], height, () => undefined)).toBe(cars);
  // rybník bez známé hladiny: rozhoduje obrys, ostrov uprostřed je suchý
  const pond = shoreRings([{ k: 'water', p: [10, -30, 60, -30, 60, 30, 10, 30], holes: [[15, -5, 25, -5, 25, 5, 15, 5]] }, { k: 'park', p: [-9, -9, 9, -9, 9, 9] }]);
  expect(xs(filterParkingWater(cars, pond, () => 5, () => undefined))).toEqual([0, 8.6, 20]);
});

it('skutečná data: u Kampy zmizí auta ve vodě, v celém městě jen desítky', () => {
  const base = decodeBase(read('world/base.bin')), water = groundWaterSampler(base.water, decodeTerrain(read('terrain.bin')), base.bbox, readRiver());
  const gone: number[][] = [], shores = shoreRings(base.water);
  let all = 0;
  for (const file of readdirSync('public/data/world').filter((f) => /^t_-?\d+_-?\d+\.bin$/.test(f))) {
    const cars = decodeTile(Uint8Array.from(read('world/' + file)).buffer).cars;
    if (!cars?.length) continue;
    const kept = filterParkingWater(cars, shores, water.heightAt, water.riverLevelNear);
    all += cars.length / 3;
    for (let i = 0, k = 0; i < cars.length; i += 3) if (kept[k] === cars[i] && kept[k + 1] === cars[i + 1]) k += 3; else gone.push([cars[i], cars[i + 1]]);
  }
  // místa nad vodou u Kampy, jak ležela před zúžením ulice podle obrubníků (skutečný terén a hladina)
  const { p } = decodeTile(Uint8Array.from(read('world/t_-2_0.bin')).buffer).roads.find((r) => r.id === 27122509)!;
  const bank = Math.atan2(p[2] - p[0], p[3] - p[1]);
  for (const [x, z] of [[-866, 173.1], [-865.3, 167.3], [-864.6, 161.4]]) expect(filterParkingWater(Float32Array.of(x, z, bank), shores, water.heightAt, water.riverLevelNear).length, `${x}, ${z}`).toBe(0);
  expect(gone.length).toBeLessThan(150);
}, 60000);
