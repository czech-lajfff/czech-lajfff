// A/B C01 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const terrainY = new Map([
  ['-11/8', 137], ['-12/7', 149.6], ['-11/9', 103.3],
]);
const cases = new Map([
  ['-11/8', {
    tile: [-11, 8], boundary: [-5099, 4490], route: [[-5100, 4485], [-5100, 4515]],
    entrance: { osm: 3901835527, type: 'restaurant' },
  }],
  ['-12/7', {
    tile: [-12, 7], boundary: [-5505, 3895], route: [[-5510, 3895], [-5490, 3895]],
    entrance: { osm: 13286656401, type: 'restaurant' },
  }],
  ['-11/9', {
    tile: [-11, 9], boundary: [-5099, 4510], route: [[-5100, 4515], [-5100, 4485]],
    entrance: { osm: 848692681, type: 'restaurant' },
  }],
]);
const requested = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const selected = requested ? [[requested, cases.get(requested)]] : [...cases];
if (selected.some(([key, value]) => !value || key !== `${value.tile[0]}/${value.tile[1]}`)) {
  throw new Error('--tile musí být −11/8, −12/7 nebo −11/9.');
}

for (const [label, { tile, boundary: [bx, bz], route, entrance }] of selected) {
  const y = terrainY.get(label), cx = tile[0] * 500 + 250, cz = tile[1] * 500 + 250;
  const views = [
    ['den', [cx, y + 1.65, cz], [cx + 25, y + 12, cz]],
    ['strechy', [cx, y + 85, cz], [cx + 25, y + 15, cz]],
    ['dalky', [cx - 240, y + 140, cz - 210], [cx, y + 25, cz]],
    ['letadlo', [cx, y + 320, cz], [cx + 2, y, cz]],
    ['hranice', [bx, y + 42, bz], [bx + 20, y + 12, bz + 20]],
  ];
  await checkIprBuildingBatch({
    label: `p13-c01-${tile[0]}_${tile[1]}`, tile, previous: [], views,
    routes: [route], entrances: [entrance],
  });
}
