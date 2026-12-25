// A/B M08 přes sdílenou kontrolu dávek IPR 3D; vyber tile přes --tile=x,z.
// --mode= a --no-multidraw zpracovává sdílená knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tileLabel = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-1,10';
const tile = tileLabel.split(',').map(Number);
const scenes = new Map([
  ['-1,10', { center: [-250, 5250], border: [-5, 5300], look: [25, 16, 5298],
    route: [[-5, 5300], [10, 5301]], entrance: { osm: 3213844567, type: 'cafe' } }],
  ['0,10', { center: [250, 5250], border: [5, 5300], look: [-25, 16, 5298],
    route: [[10, 5301], [-5, 5300]], entrance: { osm: 3665732840, type: 'restaurant' } }],
  ['4,9', { center: [2250, 4750], border: [2497, 4660], look: [2512, 17, 4670],
    route: [[2498, 4661], [2504, 4666]], entrance: { osm: 344785256, type: 'restaurant' } }],
  ['-2,10', { center: [-750, 5250], border: [-505, 5229], look: [-525, 16, 5229],
    route: [[-515, 5229], [-485, 5229]], entrance: { osm: 316806703, type: 'restaurant' } }],
]);
const scene = scenes.get(tileLabel);
if (!scene || tile.length !== 2 || tile.some(value => !Number.isSafeInteger(value))) {
  throw new Error('Zadejte jednu dlaždici M08 přes --tile=-1,10 | 0,10 | 4,9 | -2,10.');
}
const [cx, cz] = scene.center;
const [bx, bz] = scene.border;
const [lx, ly, lz] = scene.look;
const views = [
  ['den', [cx, null, cz], [cx + 25, 20, cz - 20]],
  ['strechy', [cx, 85, cz], [cx + 30, 18, cz - 30]],
  ['dalky', [cx - 150, 180, cz + 150], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', [bx, null, bz], [lx, ly, lz]],
];

await checkIprBuildingBatch({
  label: `p4-m08-${tile[0]}_${tile[1]}`, tile, previous: [], views,
  routes: [scene.route],
  entrances: [scene.entrance],
});
