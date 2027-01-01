import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport, facadeRoofHeight, markFreeEdges, markGableEdges } from '../../src/world/buildingGeometry';
import { BAY_W, FLOOR_H, STYLE_FLAG, floorCount } from '../../src/world/facade';
import { sampleHeight } from '../../src/world/heightfield';
import { highFoot } from '../../src/world/roofHeights';
import { publishedHeights, raise } from '../lib/roof-heights';

const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
const lod = decodeLod(unpackWorldSync(readFileSync('public/data/world/lod.bin')));
const heights = publishedHeights();
const ground = (x: number, z: number) => sampleHeight(terrain, x, z);
const topOf = (position: ArrayLike<number>) => {
  let max = -Infinity;
  for (let i = 1; i < position.length; i += 3) max = Math.max(max, position[i]);
  return max + terrain.waterLevelAsl;
};

it.each([
  [31542988, 0, 2, 243.23, 236.69, 5],
  [489860976, -1, 1, 225.13, 214.12, 4],
  [173673083, 0, 0, 219.82, 214.05, 5],
])('dům %i používá zaměřenou korunu a doložené řady průčelí', (id, tx, tz, ridge, eave, rows) => {
  const tile = decodeTile(unpackWorldSync(readFileSync(`public/data/world/t_${tx}_${tz}.bin`)));
  const rec = tile.buildings.find(b => b.id === id)!;
  raise([rec], terrain, heights);
  const foot = (p: ArrayLike<number>) => {
    let min = Infinity;
    for (let i = 0; i < p.length; i += 2) min = Math.min(min, ground(p[i], p[i + 1]));
    return min;
  };
  const top = highFoot(rec.p, ground) + rec.h;
  const info = { rec, base: foot(rec.p), top, streetHeight: ground };
  markGableEdges([info], tile.roads);
  markFreeEdges([info]);
  const geo = buildTileGeometry([info], () => false)!;
  expect(topOf(geo.position)).toBeCloseTo(ridge, 1);
  expect(top + terrain.waterLevelAsl - facadeRoofHeight(rec)).toBeCloseTo(eave, 1);
  expect(topOf(buildWalkableRoofSupport(info)!)).toBeCloseTo(ridge, 1);

  const wallTop = rows * FLOOR_H;
  let topRow = false;
  for (let i = 0; i < geo.extra.length; i += 4) {
    const [, v, run, pack] = geo.extra.subarray(i, i + 4);
    if (run < BAY_W || Math.abs(v - wallTop) > 0.001 || pack <= 0) continue;
    if (floorCount(pack % STYLE_FLAG) === rows - 1) topRow = true;
  }
  expect(topRow).toBe(true);

  const b = lod.tiles.find(t => t.tx === tx && t.tz === tz)!.buildings.find(b => b.id === id)!;
  raise([b], terrain, heights);
  const far = buildLodGeometry([{ b, base: highFoot(b.p, ground), tx, tz }], undefined, true)!;
  expect(topOf(far.position)).toBeCloseTo(ridge, 1);
});
