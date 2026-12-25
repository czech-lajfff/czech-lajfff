// A/B V14 přes sdílenou kontrolu dávek IPR 3D.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [2750, null, -4750], [2790, 20, -4750]],
    ['strechy', [2750, 85, -4750], [2790, 18, -4750]],
    ['dalky', [2200, 180, -4900], [2780, 20, -4900]],
    ['letadlo', [2750, 320, -4750], [2750, 0, -4750]],
    ['hranice', [2885, null, -4510], [2885, 18, -4500]],
  ],
  // Ulice Štíbrova přechází přes z = −4 500 m mezi dlaždicemi 5/−10 a 5/−9.
  routes: [[[2885, -4505], [2884.2, -4497]]],
  entrances: [{ osm: 1122326074, type: 'restaurant' }],
};

await checkIprBuildingBatch({ label: 'p8-v14-5_-10', tile: [5, -10], previous: [], ...test });
