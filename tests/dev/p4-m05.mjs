// A/B proudu M05 přes sdílenou kontrolu dávek IPR 3D; tile=4/7|2/8|3/8|5/7.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tests = {
  '4/7': {
    tile: [4, 7], center: [2250, 3750],
    boundary: [[2490, null, 3986], [2530, 18, 3986]],
    routes: [[[2470, 3986], [2500, 3986], [2530, 3986]]],
    entrances: [
      { osm: 528759819, type: 'shop' }, { osm: 528759820, type: 'restaurant' },
      { osm: 444662243, type: 'restaurant' }, { osm: 5196396124, type: 'restaurant' },
      { osm: 8044105212, type: 'bar' }, { osm: 8207134434, type: 'restaurant' },
      { osm: 955964354, type: 'hotel' }, { osm: 1316628928, type: 'shop' },
      { osm: 11414473521, type: 'shop' }, { osm: 13204333368, type: 'shop' },
    ],
  },
  '2/8': {
    tile: [2, 8], center: [1250, 4250],
    boundary: [[1510, null, 4255], [1490, 18, 4235]],
    routes: [[[1525, 4267], [1500, 4246], [1475, 4223]]],
    entrances: [
      { osm: 316725404, type: 'restaurant' }, { osm: 2189114219, type: 'fast_food' },
      { osm: 2215122904, type: 'fast_food' }, { osm: 2280121195, type: 'pub' },
      { osm: 2375920052, type: 'cafe' }, { osm: 2426365032, type: 'restaurant' },
      { osm: 3503692391, type: 'cafe' }, { osm: 3503709555, type: 'restaurant' },
      { osm: 9484230089, type: 'restaurant' }, { osm: 10870319726, type: 'restaurant' },
      { osm: 10884014277, type: 'restaurant' },
    ],
  },
  '3/8': {
    tile: [3, 8], center: [1750, 4250],
    boundary: [[1490, null, 4235], [1510, 18, 4255]],
    routes: [[[1475, 4223], [1500, 4246], [1525, 4267]]],
    entrances: [
      { osm: 2280121200, type: 'restaurant' }, { osm: 3504373523, type: 'cafe' },
      { osm: 3721318852, type: 'restaurant' }, { osm: 4166981195, type: 'shop' },
      { osm: 5646138014, type: 'restaurant' }, { osm: 4822474553, type: 'shop' },
      { osm: 11409346662, type: 'shop' }, { osm: 11945629693, type: 'shop' },
      { osm: 12923541214, type: 'shop' }, { osm: 13426507365, type: 'shop' },
    ],
  },
  '5/7': {
    tile: [5, 7], center: [2750, 3750],
    boundary: [[2510, null, 3986], [2470, 18, 3986]],
    routes: [[[2530, 3986], [2500, 3986], [2470, 3986]]],
    entrances: [
      { osm: 528747904, type: 'restaurant' }, { osm: 2149675650, type: 'restaurant' },
    ],
  },
};

const label = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4/7';
const test = tests[label];
if (!test) throw new Error(`Neznámá dlaždice ${label}; použijte 4/7, 2/8, 3/8 nebo 5/7.`);
const [x, z] = test.center;
const views = [
  ['den', [x - 25, null, z], [x, 18, z]],
  ['strechy', [x - 25, 85, z], [x, 18, z]],
  ['dalky', [x - 500, 180, z - 120], [x, 20, z]],
  ['letadlo', [x, 320, z], [x, 0, z]],
  ['hranice', test.boundary[0], test.boundary[1]],
];

await checkIprBuildingBatch({ label: `p4-m05-${label.replace('/', '_')}`, tile: test.tile,
  previous: [], views, routes: test.routes, entrances: test.entrances });
