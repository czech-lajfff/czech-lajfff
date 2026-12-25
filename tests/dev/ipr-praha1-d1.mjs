// Kamery pro dávku 1 a kontrola hranice s původním pilotem.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'ipr-praha1-d1',
  tile: [-3, -1],
  previous: [{ tile: [-4, -1], ridge: [-1646.2, 57.6, -117.3] }],
  views: [
    ['nerudova', [-1389, null, -121.5], [-1384, 38, -139]],
    ['strechy', [-1428, 77, -86], [-1416, 42, -148]],
    ['hranice', [-1520, 60, -104], [-1459, 42, -145]],
  ],
  route: [[-1520, -112.9], [-1505, -113.5], [-1490, -114.3], [-1476, -115.1]],
});
