// A/B Q06 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
// Nejdřív spusťte na základu `--mode=main`, potom po sestavení `davka`, `chybi` a `chybny-hash`.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tiles = [
  {
    tile: [-7, -3], center: [-3250, -1250], boundary: [-3010, -1300], lookAcross: [-2980, 20, -1300],
    routes: [[[-3024.1, -1297.5], [-3000.5, -1299.3], [-2964.5, -1302.3]]],
    entrances: [{ osm: 3393533162, type: 'restaurant' }, { osm: 3393533163, type: 'cafe' }],
  },
  {
    tile: [-5, -6], center: [-2250, -2750], boundary: [-2510, -2504], lookAcross: [-2480, 20, -2504],
    routes: [[[-2470, -2507.3], [-2501.5, -2501.5], [-2508.6, -2501]]],
    entrances: [{ osm: 1966472763, type: 'restaurant' }],
  },
  {
    tile: [-6, -5], center: [-2750, -2250], boundary: [-2510, -2480], lookAcross: [-2480, 20, -2480],
    routes: [[[-2505.7, -2490.3], [-2500.3, -2473.7], [-2497, -2463]]],
    entrances: [{ osm: 13031959351, type: 'cafe' }, { osm: 13483159475, type: 'fast_food' }],
  },
  {
    tile: [-4, -7], center: [-1750, -3250], boundary: [-1510, -3315], lookAcross: [-1480, 20, -3315],
    routes: [],
    entrances: undefined,
  },
];

const only = process.argv.find(a => a.startsWith('--tile='))?.slice('--tile='.length);
for (const { tile, center: [x, z], boundary: [bx, bz], lookAcross, routes, entrances } of tiles) {
  if (only && tile.join('/') !== only) continue;
  const key = tile.join('/').replaceAll('-', 'm');
  const views = [
    ['den', [x, null, z], [x + 30, 20, z]],
    ['strechy', [x, 85, z], [x + 30, 18, z]],
    ['dalky', [x - 150, 180, z + 60], [x, 20, z]],
    ['letadlo', [x, 320, z], [x, 0, z]],
    ['hranice', tile[0] === -4 && tile[1] === -7 ? [x, null, z] : [bx, null, bz], lookAcross],
  ];
  await checkIprBuildingBatch({
    label: `p6-q06-${key}`, tile, previous: [], views, routes, entrances,
  });
}
