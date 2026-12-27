import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, encodeLod } from '../../src/data/worldCodec.mjs';
import { UPPER_START } from '../../src/world/iprFacadeLevels';
import { sampleHeight } from '../../src/world/heightfield';
import { buildTileGeometry, facadeRoofHeight, simplifyLodList } from '../../src/world/buildingGeometry';
import { publishedHeights, raise, roofAsl } from '../lib/roof-heights';

const cases = new Map([
  [31927555, 201.4], [27627640, 203], [30746270, 203.5], [30158151, 204.1], [158484392, 200.3], [36737328, 195.8],
  [32072653, 211.0],
  [31715114, 252.8],
  [29121760, 209.9],
  [45073694, 296.2],
  [45071334, 324.1],
  [45071283, 325.3],
  [44385206, 293.6],
  [49832838, 273.3],
  [49733489, 319.2],
  [49366671, 327.5],
  [26346389, 298.7],
  [45100285, 352.8],
  [49357761, 363.5],
  [34730534, 284.6],
  [62139979, 263.0],
  [49872523, 237.4],
  [61396120, 243.8],
  [316862035, 275.4],
  [126176265, 253.9],
  [62009211, 274.3],
  [62008997, 270.4],
  [149100062, 281.2],
]);
const read = (file: string) => readFileSync('public/data/' + file);

it('dvorní křídla mají vlastní okap v detailu i po opětovném načtení vzdálených bloků', () => {
  const terrain = decodeTerrain(read('terrain.bin')), heights = publishedHeights();
  const near = readdirSync('public/data/world').filter(f => f.startsWith('t_'))
    .flatMap(f => decodeTile(read('world/' + f)).buildings.filter(b => cases.has(b.id)));
  const far = decodeLod(read('world/lod.bin')).tiles.flatMap(t => t.buildings.filter(b => cases.has(b.id)));
  for (const [id, asl] of cases) {
    const parts = raise(near.filter(b => b.id === id), terrain, heights);
    expect(parts, String(id)).toHaveLength(2);
    const lod = raise(far.filter(b => b.id === id), terrain, heights);
    const back = raise(decodeLod(encodeLod({ tiles: [{ tx: 0, tz: 0, buildings: lod }] })).tiles[0].buildings, terrain, heights);
    for (const list of [parts, lod, back]) {
      expect(list).toHaveLength(2);
      expect(roofAsl(list[0], terrain)).toBeCloseTo(asl, 1);
      expect(roofAsl(list[1], terrain)).toBeCloseTo(heights.get(id)![0], 1);
      for (const b of list) expect(facadeRoofHeight(b)).toBe(0);
    }
    for (const limit of [120, 400]) {
      const farParts = simplifyLodList(back.map(b => ({ b })), limit);
      expect(farParts).toHaveLength(2);
      farParts.forEach(({ b }, i) => expect(b.p).toBe(back[i].p));
    }
  }
});

it('Nad cihelnou začíná řada celých oken až na střeše nižšího křídla', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const [low, high] = raise(decodeTile(read('world/t_0_9.bin')).buildings.filter(b => b.id === 49872523), terrain);
  const list = [low, high].map(rec => ({ rec, base: 50, top: roofAsl(rec, terrain) - terrain.waterLevelAsl }));
  const common = (x: number, z: number) => [low, high].every(b =>
    b.p.some((v, i) => i % 2 === 0 && v === x && b.p[i + 1] === z));
  const mesh = buildTileGeometry(list, () => false)!;
  const bottom = new Set<number>();
  for (let i = 0; i < mesh.position.length / 3; i++) {
    const [x, y, z] = mesh.position.subarray(3 * i, 3 * i + 3);
    if (!common(x, z) || Math.abs(y - list[0].top) > 0.001 || mesh.extra[4 * i + 2] <= 0) continue;
    if (Math.abs(mesh.extra[4 * i + 1] - UPPER_START) < 0.001) bottom.add(x);
  }
  expect(bottom.size).toBe(2);
});

it('jiným stavbám se stejnou hranou a společným obrysem rozvrh oken nemění', () => {
  const whole = Float32Array.of(0, 0, 20, 0, 20, 10, 0, 10);
  const blocks = [0, 10].map((x, i) => ({
    rec: { id: 12345, h: 8 + i * 6, rise: 0, p: Float32Array.of(x, 0, x + 10, 0, x + 10, 10, x, 10) },
    base: 0, top: 8 + i * 6,
  }));
  const withOutline = blocks.map(b => ({ ...b, rec: { ...b.rec, whole } }));
  expect(buildTileGeometry(withOutline, () => false)!.extra).toEqual(buildTileGeometry(blocks, () => false)!.extra);
});

it('u šikmé střechy haly tržnice uzavírá zeď i pás od okapu po hřeben', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const [low, high] = raise(decodeTile(read('world/t_0_0.bin')).buildings.filter(b => b.id === 8264119), terrain);
  const list = [low, high].map(rec => ({ rec, base: 0, top: roofAsl(rec, terrain) - terrain.waterLevelAsl }));
  const mesh = buildTileGeometry(list, () => false)!;
  const eave = list[0].top - facadeRoofHeight(low);
  expect(eave).toBeLessThan(list[0].top);
  const ends = new Set<number>();
  for (let i = 0; i < mesh.index.length; i += 3) {
    const points = Array.from(mesh.index.subarray(i, i + 3), j => mesh.position.subarray(3 * j, 3 * j + 3));
    if (!points.every(([x, , z]) => Math.abs(x + z - 393.5) < 0.001)) continue;
    if (!points.some(([, y]) => y >= list[0].top - 0.001)) continue;
    for (const [x, y] of points) if (y <= eave + 0.001) ends.add(x);
  }
  expect(ends.size).toBe(2);
});

it('odsazená stěna má nad křídlem celá okna a pod nimi zůstává uzavřená', () => {
  const terrain = decodeTerrain(read('terrain.bin'));
  const found: number[] = [];
  const heights = publishedHeights();
  for (const f of readdirSync('public/data/world').filter(f => f.startsWith('t_'))) {
    for (const b of decodeTile(read('world/' + f)).buildings.filter(b => cases.has(b.id))) {
      const [low, high] = raise([b], terrain, heights);
      const list = [low, high].map(rec => ({ rec,
        base: Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]))),
        top: roofAsl(rec, terrain) - terrain.waterLevelAsl }));
      const mesh = buildTileGeometry(list, () => false)!;
      const ends = new Set<number>();
      const foot = new Set<number>();
      for (let i = 0; i < mesh.position.length / 3; i++) {
        const [x, y, z] = mesh.position.subarray(3 * i, 3 * i + 3);
        if (low.p.some((v, j) => j % 2 === 0 && v === x && low.p[j + 1] === z)) continue;
        const j = high.p.findIndex((v, k) => k % 2 === 0 && v === x && high.p[k + 1] === z);
        if (j < 0 || mesh.extra[4 * i + 2] <= 0) continue;
        if (y < list[0].top - 0.01) foot.add(j);
        if (Math.abs(y - list[0].top) < 0.001 && Math.abs(mesh.extra[4 * i + 1] - UPPER_START) < 0.001) ends.add(j);
      }
      if (!ends.size) continue;
      expect(ends.size, String(b.id)).toBe(2);
      for (const j of ends) expect(foot.has(j)).toBe(true);
      found.push(b.id);
    }
  }
  expect(found.sort()).toEqual([36737328, 44385206, 49357761, 49872523]);
});
