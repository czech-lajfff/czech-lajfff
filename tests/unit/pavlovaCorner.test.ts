import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { highFoot } from '../../src/world/roofHeights';
import { sampleHeight } from '../../src/world/heightfield';
import { buildTileGeometry } from '../../src/world/buildingGeometry';
import { publishedHeights, raise } from '../lib/roof-heights';

import { FLOOR_H, packFacade } from '../../src/world/facade';
import { UPPER_START } from '../../src/world/iprFacadeLevels';

const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const lod = decodeLod(readFileSync('public/data/world/lod.bin'));
const heights = publishedHeights();
const ground = (x: number, z: number) => sampleHeight(terrain, x, z);

it('čp. 1787 na náměstí I. P. Pavlova má v obou detailech hřeben Prah62 a nad parterem 3 + 1 patra', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_1_2.bin'));
  const rec = tile.buildings.find(b => b.id === 34119273)!;
  const far = lod.tiles.find(t => t.tx === 1 && t.tz === 2)!.buildings.find(b => b.id === rec.id)!;
  for (const b of [rec, far]) {
    raise([b], terrain, heights);
    expect(b.rise).toBe(5.15);
    expect(Math.abs(highFoot(b.p, ground) + b.h + terrain.waterLevelAsl - 256.51)).toBeLessThan(.051);
  }
  const base = highFoot(rec.p, ground);
  const mesh = buildTileGeometry([{ rec, base, top: base + rec.h }], () => false)!;
  expect(mesh.index.length / 3).toBeLessThan(3000);
  const bands = new Set<number>();
  let ridge = -Infinity, eave = -Infinity;
  for (let i = 0; i < mesh.extra.length; i += 4) {
    const y = mesh.position[i / 4 * 3 + 1] + terrain.waterLevelAsl;
    ridge = Math.max(ridge, y);
    if (Math.abs(mesh.extra[i + 1] - UPPER_START) < .001) bands.add(mesh.extra[i + 3]);
    if (Math.abs(mesh.extra[i + 1] - 2 * FLOOR_H) < .001 && mesh.extra[i + 3] === Math.fround(packFacade(2 * FLOOR_H, 1))) {
      eave = Math.max(eave, y);
    }
  }
  expect(Math.abs(eave - 251.36)).toBeLessThan(.051);
  expect(Math.abs(ridge - 256.51)).toBeLessThan(.051);
  expect(bands).toEqual(new Set([2, 4].map(n => Math.fround(packFacade(n * FLOOR_H, 1)))));
});
