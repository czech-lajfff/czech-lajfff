// A/B O04 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = [
  {
    tile: [9, -9], center: [4750, -4250], boundary: [[4990, -4125.5], [5010, -4125.5]],
    entrance: { osm: 3657221780, type: 'restaurant' },
  },
  {
    tile: [11, -6], center: [5750, -2750], boundary: [[5510, -2551.6], [5490, -2551.6]],
    entrance: { osm: 309110022, type: 'restaurant' },
  },
  {
    tile: [10, -8], center: [5250, -3750], boundary: [[5010, -3609.2], [4990, -3609.2]],
    entrance: { osm: 1288090120, type: 'restaurant' },
  },
  {
    tile: [11, -7], center: [5750, -3250], boundary: [[5510, -3511.3], [5490, -3511.3]],
    entrance: { osm: 4530704023, type: 'restaurant' },
  },
];

const requested = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const selected = requested ? cases.filter(({ tile }) => tile.join(',') === requested) : cases;
if (!selected.length) throw new Error(`Neznámá dlaždice O04: ${requested}.`);

for (const { tile, center: [x, z], boundary: route, entrance } of selected) {
  const [inside, outside] = route;
  const [tx, tz] = tile;
  const views = [
    ['den', [x - 40, null, z - 40], [x, 20, z]],
    ['strechy', [x - 40, 85, z - 40], [x, 20, z]],
    ['dalky', [x - 300, 180, z - 300], [x, 20, z]],
    ['letadlo', [x, 320, z], [x, 0, z]],
    ['hranice', [inside[0], null, inside[1]], [outside[0], 20, outside[1]]],
  ];
  await checkIprBuildingBatch({
    label: `p9-o04-${tx}_${tz}`, tile, previous: [], views,
    routes: [[inside, outside]], entrances: [entrance],
  });
}
