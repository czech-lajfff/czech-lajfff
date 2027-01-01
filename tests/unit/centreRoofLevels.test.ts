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
  [530531763, -1, 1, 225.75, 216.40, 5],
  [28787243, -1, 1, 216.76, 210.50, 0],
  [28787245, -1, 1, 220.80, 216.64, 0],
  [491284270, -1, -1, 224.70, 216.54, 4],
  [491284267, -1, -1, 222.25, 216.54, 4],
  [491284268, -1, -1, 224.32, 216.54, 4],
  [491284269, -1, -1, 224.54, 216.54, 4],
  [28787776, -1, 2, 224.56, 219.32, 0],
  [28787777, -1, 2, 224.88, 219.31, 6],
  [28787778, -1, 2, 224.44, 219.17, 0],
  [27375230, -2, 2, 224.7, 221.1, 6],
  [28738236, -2, 2, 222.3, 218.0, 6],
  [28738237, -2, 2, 223.1, 218.3, 6],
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

  if (rows > 0) {
    const wallTop = rows * FLOOR_H;
    let topRow = false;
    for (let i = 0; i < geo.extra.length; i += 4) {
      const [, v, run, pack] = geo.extra.subarray(i, i + 4);
      if (run < BAY_W || Math.abs(v - wallTop) > 0.001 || pack <= 0) continue;
      if (floorCount(pack % STYLE_FLAG) === rows - 1) topRow = true;
    }
    expect(topRow).toBe(true);
  }

  const b = lod.tiles.find(t => t.tx === tx && t.tz === tz)!.buildings.find(b => b.id === id)!;
  raise([b], terrain, heights);
  const far = buildLodGeometry([{ b, base: highFoot(b.p, ground), tx, tz }], undefined, true)!;
  expect(topOf(far.position)).toBeCloseTo(ridge, 1);
});

it.each([
  [67239, 226.1, 4],
  [497192163, 226.1, 4],
  [497192164, 220.5, 3],
])('část Právnické fakulty %i při zvýšení zachová původní řady', (id, ridge, rows) => {
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_-1_-1.bin')));
  const rec = tile.buildings.find(b => b.id === id)!;
  const base = Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => ground(rec.p[i * 2], rec.p[i * 2 + 1])));
  const foot = highFoot(rec.p, ground);
  const rowsBefore = floorCount(foot + rec.h - facadeRoofHeight(rec) - base) + 1;
  expect(rowsBefore).toBe(rows);
  raise([rec], terrain, heights);
  const info = { rec, base, top: foot + rec.h, streetHeight: ground };
  markGableEdges([info], tile.roads);
  markFreeEdges([info]);
  const geo = buildTileGeometry([info], () => false)!;
  expect(topOf(geo.position)).toBeCloseTo(ridge, 1);
  let maxRows = 0;
  for (let i = 0; i < geo.extra.length; i += 4) {
    const [, , run, pack] = geo.extra.subarray(i, i + 4);
    if (run >= BAY_W && pack > 0) maxRows = Math.max(maxRows, floorCount(pack % STYLE_FLAG) + 1);
  }
  expect(maxRows).toBe(rowsBefore);
});
