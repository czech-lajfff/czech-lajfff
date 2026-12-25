// A/B Q09 přes sdílenou kontrolu dávek IPR 3D; --mode= a --no-multidraw přebírá knihovna.
// Použití: node tests/dev/p6-q09.mjs --tile=-8/-3 [--mode=davka] [--out=/…]
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-8/-3', { tile: [-8, -3], ground: 88.5 }],
  ['-4/-8', { tile: [-4, -8], ground: -12.4 }],
  ['-8/-4', { tile: [-8, -4], ground: 126.8 }],
  ['-6/-7', { tile: [-6, -7], ground: 81.1 }],
]);
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice('--tile='.length);
const selected = cases.get(tileArg);
if (!selected) throw new Error(`Použijte --tile= a jednu dlaždici Q09: ${[...cases.keys()].join(', ')}.`);

const [tx, tz] = selected.tile;
const label = `${tx}/${tz}`;
const centerX = tx * 500 + 250, centerZ = tz * 500 + 250;
const minZ = tz * 500, ground = selected.ground;
const views = [
  ['den', [centerX, null, centerZ], [centerX + 30, ground + 15, centerZ + 20]],
  ['strechy', [centerX, ground + 85, centerZ], [centerX + 25, ground + 15, centerZ + 15]],
  ['dalky', [centerX - 450, ground + 180, centerZ - 250], [centerX, ground + 15, centerZ]],
  ['letadlo', [centerX, 320, centerZ], [centerX, ground + 15, centerZ]],
  ['hranice', [centerX, ground + 30, minZ + 10], [centerX, ground + 15, minZ - 15]],
];

const walkAcross = label === '-8/-4';
await checkIprBuildingBatch({
  label: `p6-q09-${tx}_${tz}`, tile: selected.tile, previous: [], views,
  // U Beránky přechází z = −1 500 mezi Q09 `−8/−4` a `−8/−3`.
  routes: walkAcross ? [[[-3862.5, -1504], [-3903.5, -1496]]] : [],
  entrances: walkAcross ? [
    { osm: 303368020, type: 'restaurant' },
    { osm: 361729237, type: 'restaurant' },
    { osm: 5938647494, type: 'restaurant' },
    { osm: 302681695, type: 'shop' },
    { osm: 303368023, type: 'shop' },
    { osm: 714172070, type: 'shop' },
    { osm: 3152333143, type: 'shop' },
    { osm: 3393533161, type: 'shop' },
    { osm: 3574203193, type: 'shop' },
    { osm: 5775680917, type: 'shop' },
    { osm: 5938647608, type: 'shop' },
    { osm: 5938647687, type: 'shop' },
    { osm: 13071088011, type: 'shop' },
    { osm: 14165427412, type: 'shop' },
  ] : undefined,
});
