// A/B O02 přes sdílenou kontrolu IPR3; --tile=x,z a --mode=main|davka|chybi|chybny-hash.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['10,-5', { boundary: [[5300, null, -2515], [5300, 18, -2485]],
    route: [[5299.1, -2499.8], [5295.5, -2513]] }],
  ['11,-2', { boundary: [[5750, null, -1015], [5750, 18, -985]],
    route: [[5755.6, -1002.7], [5744.2, -999.2]] }],
  ['11,-3', { boundary: [[5750, null, -985], [5750, 18, -1015]],
    route: [[5755.6, -1002.7], [5744.2, -999.2]] }],
  ['10,-6', { boundary: [[5300, null, -2485], [5300, 18, -2515]],
    route: [[5299.1, -2499.8], [5295.5, -2513]] }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '10,-5';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const [tx, tz] = tile, x = tx * 500 + 250, z = tz * 500 + 250;
const views = [
  ['den', [x, null, z], [x + 30, 20, z]],
  ['strechy', [x, 85, z], [x + 30, 18, z]],
  ['dalky', [x - 500, 180, z - 100], [x, 20, z]],
  ['letadlo', [x, 320, z], [x, 0, z]],
  ['hranice', ...test.boundary],
];
const entrances = tile[0] === 10 && tile[1] === -5 ? [
  { osm: 315017360, type: 'restaurant' },
  { osm: 315982610, type: 'restaurant' },
  { osm: 13274425866, type: 'cafe' },
  { osm: 6982522548, type: 'fast_food' },
] : undefined;
await checkIprBuildingBatch({
  label: `p9-o02-${tx}_${tz}`, tile, previous: [], views,
  // Trasy sledují pěší hrany OSM přes hranice 10/−5 ↔ 10/−6 a 11/−2 ↔ 11/−3.
  routes: [test.route], entrances,
});
