// A/B R13 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { join } from 'node:path';

const scenarios = [
  { tile: [-4, 9], boundary: [-1750, 4988], look: [-1750, 18, 5012], route: [[-1951, 4996], [-1951, 5005]] },
  { tile: [-10, 4], boundary: [-4988, 2090], look: [-5012, 18, 2090], route: [[-4995, 2089], [-5008, 2089.5]] },
  { tile: [-5, 9], boundary: [-2012, 4679], look: [-1988, 18, 4669], route: [[-2003, 4679.7], [-1998, 4669]],
    entrances: [{ osm: 1712556993, type: 'pub' }] },
  { tile: [-8, 7], boundary: [-4012, 3661], look: [-3988, 18, 3659], route: [[-3997.5, 3661], [-4003, 3658.9]] },
];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const chosen = tileArg ? scenarios.filter(s => s.tile.join(',') === tileArg) : scenarios;
if (!chosen.length) throw new Error(`Neznámá dlaždice R13: ${tileArg}.`);
const outArg = process.argv.find(arg => arg.startsWith('--out='))?.slice(6);
const baselineRoot = process.argv.find(arg => arg.startsWith('--baseline-root='))?.slice(16) ??
  'test-results/p5-r13/main';
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const outputBase = outArg ?? `test-results/p5-r13/${mode}`;
const baseArgs = process.argv.filter(arg => !arg.startsWith('--out=') && !arg.startsWith('--baseline-root=') &&
  !arg.startsWith('--srovnat='));
const originalArgs = process.argv;

for (const scenario of chosen) {
  const [tx, tz] = scenario.tile;
  const cx = tx * 500 + 250, cz = tz * 500 + 250;
  const views = [
    ['den', [cx, null, cz], [cx + 30, 18, cz]],
    ['strechy', [cx, 85, cz], [cx + 35, 18, cz]],
    ['dalky', [cx - 500, 180, cz], [cx, 18, cz]],
    ['letadlo', [cx, 320, cz], [cx, 0, cz]],
    ['hranice', [scenario.boundary[0], null, scenario.boundary[1]], scenario.look],
  ];
  const label = `p5-r13-${tx}_${tz}`;
  process.argv = [
    ...baseArgs,
    `--out=${join(outputBase, `${tx}_${tz}`)}`,
    ...(mode === 'main' ? [] : [`--srovnat=${join(baselineRoot, `${tx}_${tz}`, 'main.json')}`]),
  ];
  await checkIprBuildingBatch({
    label, tile: scenario.tile, previous: [], views,
    routes: [scenario.route], entrances: scenario.entrances,
  });
}
process.argv = originalArgs;
