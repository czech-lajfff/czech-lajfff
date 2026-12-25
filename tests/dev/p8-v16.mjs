// A/B V16 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const views = [
  ['den', [1750, null, -4250], [1780, 20, -4250]],
  ['strechy', [1750, 85, -4250], [1780, 18, -4250]],
  ['dalky', [1250, 180, -4250], [1740, 20, -4250]],
  ['letadlo', [1750, 320, -4250], [1750, 0, -4250]],
  ['hranice', [1830, null, -4490], [1830, 18, -4515]],
];

await checkIprBuildingBatch({
  label: 'p8-v16-3_-9', tile: [3, -9], previous: [], views,
  // Klíčanská překračuje z = −4 500 mezi dlaždicemi 3/−9 a 3/−10.
  routes: [[[1827, -4490], [1832, -4500], [1837, -4510]]],
  entrances: [
    { osm: 2338162242, type: 'restaurant' },
    { osm: 1524392930, type: 'shop' },
    { osm: 10592257115, type: 'fast_food' },
  ],
});
