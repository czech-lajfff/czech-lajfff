import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { highFoot } from '../../src/world/roofHeights';
import { sampleHeight } from '../../src/world/heightfield';
import { buildTileGeometry } from '../../src/world/buildingGeometry';
import { publishedHeights, raise } from '../lib/roof-heights';

const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const lod = decodeLod(readFileSync('public/data/world/lod.bin'));
const heights = publishedHeights();
const ground = (x: number, z: number) => sampleHeight(terrain, x, z);
const houses = [
  [30255196, -1, 1, 217.2, 4.6],
  [35834624, -1, 3, 208.3, 4.5],
  [142323384, -1, 4, 214, 4.7],
  [390952687, 0, -1, 203.1, 6.6],
  [31655154, 0, 2, 235.7, 4.9],
];

it.each(houses)('dům %i dosáhne ve dvou úrovních detailu stejné kóty', (id, x, z, asl, rise) => {
  const tile = decodeTile(readFileSync(`public/data/world/t_${x}_${z}.bin`));
  const rec = tile.buildings.find(b => b.id === id)!;
  const far = lod.tiles.find(t => t.tx === x && t.tz === z)!.buildings.find(b => b.id === id)!;
  for (const b of [rec, far]) {
    const base = highFoot(b.p, ground);
    raise([b], terrain, heights);
    expect(b.rise).toBe(rise);
    expect(Math.abs(base + b.h + terrain.waterLevelAsl - asl)).toBeLessThanOrEqual(.051);
  }
  const base = highFoot(rec.p, ground);
  const mesh = buildTileGeometry([{ rec, base, top: base + rec.h }], () => false)!;
  let top = -Infinity;
  for (let i=1; i<mesh.position.length; i+=3) top = Math.max(top, mesh.position[i]);
  expect(Math.abs(top + terrain.waterLevelAsl - asl)).toBeLessThanOrEqual(.051);
});
