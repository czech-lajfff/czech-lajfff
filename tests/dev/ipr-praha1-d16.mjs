// Havelská. Nejprve --mode=chybi, potom --srovnat=test-results/ipr-praha1-d16/chybi.json.
import { batchRidges } from '../lib/ipr-ridges.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'ipr-praha1-d16',
  tile: [0, 0],
  previous: [],
  ridges: batchRidges['0,0'],
  views: [['Havelská', [8, null, 271], [17, 18, 279]]],
  route: [[-5, 292], [8, 277.1], [18.1, 265.5], [32.7, 278.6]],
});
