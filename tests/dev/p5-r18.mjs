// A/B proudu R18 přes sdílenou kontrolu dávek IPR 3D.
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { resolve } from 'node:path';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleGrid } from '../../tools/lib/regionBuild.mjs';

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const baseOut = resolve(option('base-out') ?? 'test-results/p5-r18');
const baselineOut = resolve(option('baseline-out') ?? baseOut);
const only = option('only');
const onlyTile = only ? only.split(',').map(Number) : null;
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));

const cases = [
  {
    tile: [-6, 10], label: 'p5-r18--6_10', center: [-2750, 5250], border: [-2505, 5229],
    target: [-2478, 18, 5229],
  },
  {
    tile: [-12, 3], label: 'p5-r18--12_3', center: [-5750, 1750], border: [-5505, 1667],
    target: [-5477, 18, 1655],
    // V Úvalu překračuje x = −5 500 mezi dlaždicemi −12/3 a −11/3.
    routes: [[[-5530, 1683], [-5503, 1667], [-5478, 1655]]],
    entrances: [
      { osm: 1491662861, type: 'pharmacy' },
      { osm: 1491804647, type: 'pharmacy' },
      { osm: 1492375099, type: 'shop' },
      { osm: 5183698141, type: 'shop' },
    ],
  },
  {
    tile: [-9, 8], label: 'p5-r18--9_8', center: [-4250, 4250], border: [-4505, 4263],
    target: [-4478, 18, 4263],
  },
  {
    tile: [-4, 11], label: 'p5-r18--4_11', center: [-1750, 5750], border: [-2005, 5637],
    target: [-1978, 18, 5637],
  },
];

for (const { tile, label, center: [x, z], border: [bx, bz], target, routes, entrances } of cases) {
  if (onlyTile && (tile[0] !== onlyTile[0] || tile[1] !== onlyTile[1])) continue;
  process.argv = process.argv.filter(arg => !arg.startsWith('--out=') && !arg.startsWith('--srovnat='));
  const resultDir = `${baseOut}/${tile[0]}_${tile[1]}`;
  process.argv.push(`--out=${resultDir}`);
  if (option('mode') !== 'main') process.argv.push(`--srovnat=${baselineOut}/${tile[0]}_${tile[1]}/main.json`);
  await checkIprBuildingBatch({
    label, tile, previous: [],
    views: [
      ['den', [x, null, z], [x + 35, 18, z - 35]],
      ['strechy', [x, 85, z], [x, 18, z]],
      ['dalky', [x - 250, 180, z + 250], [x, 18, z]],
      ['letadlo', [x, sampleGrid(terrain, x, z) + 320, z], [x, 0, z]],
      ['hranice', [bx, null, bz], target],
    ],
    routes: routes ?? [],
    ...(entrances ? { entrances } : {}),
  });
}
