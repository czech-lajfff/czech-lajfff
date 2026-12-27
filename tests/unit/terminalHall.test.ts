import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { roofDatum, TERMINAL_HALL_ID } from '../../src/world/terminalFacade';

const read = (file: string) => new Uint8Array(readFileSync(`public/data/${file}`)).buffer;

it('odbavovací hala končí pod Wilsonovou a k sadům má celé podlaží', () => {
  const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin'))), height = (x: number, z: number) => sampleHeight(terrain, x, z);
  const tile = decodeTile(read('world/t_1_0.bin')), hall = tile.buildings.find((b) => b.id === TERMINAL_HALL_ID)!;
  const ground = Array.from({ length: hall.p.length / 2 }, (_, i) => height(hall.p[i * 2], hall.p[i * 2 + 1]));
  const top = roofDatum(hall.id, Math.min(...ground), Math.max(...ground)) + hall.h;
  let points = 0;
  for (const road of tile.roads) if (road.name === 'Wilsonova') for (let i = 0; i < road.p.length; i += 2) {
    if (!pointInRing(road.p[i], road.p[i + 1], hall.p)) continue;
    points++;
    expect(height(road.p[i], road.p[i + 1])).toBeGreaterThan(top + 0.1);
  }
  expect(points).toBeGreaterThan(3);
  expect(top - height(925, 365)).toBeGreaterThan(5);
});

it('ostatní domy počítají výšku od nejvyššího terénu', () => {
  expect(roofDatum(1, 18, 25)).toBe(25);
});

it('dům pod mostem Spojovací nestojí přes vozovku', () => {
  const tile = decodeTile(read('world/t_8_-4.bin'));
  for (const id of [114314602, 662624853]) {
    const house = tile.buildings.find((b) => b.id === id)!;
    expect(house, String(id)).toBeTruthy();
    expect(isHiddenBuilding(house), String(id)).toBe(true);
  }
  expect(isHiddenBuilding(tile.buildings.find((b) => b.id === 662377632)!), 'přístřešek stanice').toBe(false);
});
