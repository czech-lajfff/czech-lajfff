// A/B T03 přes sdílenou kontrolu dávek IPR 3D; dlaždice 4/1.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [2250, null, 750], [2280, 20, 750]],
    ['strechy', [2250, 85, 750], [2280, 18, 750]],
    ['dalky', [1650, 180, 850], [2250, 20, 850]],
    ['letadlo', [2250, 320, 750], [2250, 0, 750]],
    ['hranice', [2490, null, 755], [2510, 18, 752]],
  ],
  // Chodník OSM 30861276 přechází přes hranici x = 2 500 m.
  routes: [[[2496.5, 864.9], [2503.5, 863.0]]],
  entrances: [{ osm: 343287003, type: 'cafe' }],
};

const viewArg = process.argv.find(arg => arg.startsWith('--view='))?.slice(7);
const views = viewArg ? test.views.filter(([name]) => name === viewArg) : test.views;
if (viewArg && views.length !== 1) throw new Error(`Neznámý pohled: ${viewArg}.`);
await checkIprBuildingBatch({ label: 'p3-t03', tile: [4, 1], previous: [], ...test, views });
