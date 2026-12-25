// A/B R10 přes sdílenou kontrolu dávek IPR 3D.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tiles = [
  { tile: [-9, 3], crossing: [[-4010, 1966.7], [-3990, 1966.7]],
    entrances: [{ osm: 13287711428, type: 'cafe' }] },
  { tile: [-7, 6], crossing: [[-3010, 3065.3], [-2990, 3065.3]],
    entrances: [{ osm: 4653835369, type: 'restaurant' }, { osm: 5165191287, type: 'cafe' }] },
  { tile: [-8, 5], crossing: [[-3510, 2535.5], [-3490, 2535.5]],
    entrances: [{ osm: 12633791577, type: 'shop' }] },
  { tile: [-6, 7], crossing: [[-2510, 3668], [-2490, 3668]] },
];

const only = process.argv.find(arg => arg.startsWith('--only='))?.slice(7);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
// Na −6/7 se nevybrala střecha, proto pro režimy s požadavkem na BIN zůstává jen baseline main.
const candidates = tiles.filter(row => row.tile.join('/') !== '-6/7' || mode === 'main');
for (const { tile, crossing, entrances } of candidates.filter(row => !only || row.tile.join('/') === only)) {
  const [tx, tz] = tile, x = tx * 500 + 250, z = tz * 500 + 250;
  process.argv = process.argv.filter(arg => !arg.startsWith('--srovnat='));
  if (mode === 'davka') process.argv.push(`--srovnat=test-results/p5-r10-${tx}_${tz}/bez.json`);
  const views = [
    ['den', [x, null, z], [x + 25, 20, z]],
    ['strechy', [x, 85, z], [x + 25, 18, z]],
    ['dalky', [x - 250, 180, z], [x, 20, z]],
    ['letadlo', [x, 320, z], [x, 0, z]],
    ['hranice', [crossing[0][0], 35, crossing[0][1]], [crossing[1][0], 15, crossing[1][1]]],
  ];
  await checkIprBuildingBatch({
    label: `p5-r10-${tx}_${tz}`, tile, previous: [], views,
    routes: [crossing], entrances,
  });
}
