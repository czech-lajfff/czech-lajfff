// A/B Q08 přes sdílenou kontrolu dávek IPR 3D.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const routes = new Map([
  ['-8/1', []],
  ['-6/-6', [[-2510, -2501], [-2501.5, -2501.5], [-2490, -2502.5]]],
  ['-5/-7', []],
  ['-7/-5', []],
]);
const entrances = new Map([
  ['-8/1', [{ osm: 3679432993, type: 'cafe' }]],
  ['-6/-6', [{ osm: 13970694608, type: 'restaurant' }]],
  ['-5/-7', [{ osm: 1966472763, type: 'restaurant' }]],
  ['-7/-5', [{ osm: 7935063966, type: 'cafe' }]],
]);
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-8/1';
const tile = tileArg.split('/').map(Number);
if (tile.length !== 2 || !routes.has(tileArg)) throw new Error(`Neplatná dlaždice Q08: ${tileArg}.`);
const [tx, tz] = tile, x0 = tx * 500, z0 = tz * 500, cx = x0 + 250, cz = z0 + 250;
const views = [
  ['den', [cx, null, cz], [cx + 25, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 20, 18, cz]],
  ['dalky', [cx - 560, 180, cz - 430], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx + 5, 0, cz]],
  ['hranice', [x0 + 495, null, cz], [x0 + 515, 20, cz]],
];

await checkIprBuildingBatch({
  label: `p6-q08-${tx}_${tz}`, tile, previous: [], views,
  routes: routes.get(tileArg).length ? [routes.get(tileArg)] : [], entrances: entrances.get(tileArg),
});
