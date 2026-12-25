// A/B R20 přes sdílenou kontrolu dávek IPR 3D.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = [
  {
    tile: [-7, 10], label: 'p5-r20--7_10',
    route: [[-3501.8, 5357.4], [-3496.2, 5358.6]],
    boundary: [-3500, 5358],
  },
  {
    tile: [-5, 11], label: 'p5-r20--5_11',
    route: [[-2021.7, 5506], [-2020.2, 5494]],
    boundary: [-2021, 5500],
  },
  {
    tile: [-12, 5], label: 'p5-r20--12_5',
    route: [[-5508, 2810.8], [-5492, 2810.8]],
    boundary: [-5500, 2810.8],
  },
  {
    tile: [-10, 8], label: 'p5-r20--10_8',
    route: [[-5003.3, 4141.9], [-4996.7, 4145.7]],
    boundary: [-5000, 4143.8],
    entrances: [{ osm: 13173232713, type: 'fast_food' }],
  },
];

const chosenIndex = process.argv.find(arg => arg.startsWith('--tile-index='))?.split('=')[1];
const selected = chosenIndex === undefined ? cases : [cases[Number(chosenIndex)]];
if (selected.some(item => !item)) throw new Error('--tile-index musí být 0 až 3.');

for (const { tile, label, route, boundary, entrances } of selected) {
  const [tx, tz] = tile, cx = tx * 500 + 250, cz = tz * 500 + 250;
  const views = [
    ['den', [cx, null, cz], [cx + 30, 20, cz]],
    ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
    ['dalky', [cx - 500, 180, cz], [cx - 10, 20, cz]],
    ['letadlo', [cx, 320, cz], [cx, 0, cz]],
    ['hranice', [boundary[0] - 12, null, boundary[1] - 18], [boundary[0] + 8, 18, boundary[1] + 5]],
  ];
  await checkIprBuildingBatch({
    label, tile, previous: [], views, routes: [route], entrances,
  });
}
