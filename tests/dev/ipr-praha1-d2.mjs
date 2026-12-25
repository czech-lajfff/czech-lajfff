// Tržiště, Karmelitská a přechod přes společnou hranu obou dávek.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'ipr-praha1-d2',
  tile: [-3, 0],
  previous: [
    { tile: [-4, -1], ridge: [-1646.2, 57.6, -117.3] },
    { tile: [-3, -1], ridge: [-1383.9, 42.7, -135.7] },
  ],
  views: [
    ['trziste', [-1309, null, 33], [-1293, 24, 56]],
    ['karmelitska', [-1244, null, 88], [-1264, 21, 86]],
    ['strechy', [-1244, 72, 109], [-1291, 25, 58]],
  ],
  route: [[-1453.6, -7.7], [-1451.1, -.5], [-1448.6, 4.1], [-1439.2, 7.5]],
});
