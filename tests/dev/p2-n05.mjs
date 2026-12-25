// Praha 2, N05: stejné kamery na základu, s dávkou a s HTTP 404 / chybným SHA.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'p2-n05',
  tile: [3, 2],
  previous: [],
  views: [
    // Dálku změřit první; poslední pohled zůstává u vstupu, aby se při streamingu neodsunula dlaždice.
    ['dalky', [1150, 150, 1270], [1750, 55, 1270]],
    ['strechy', [1815, 105, 1280], [1760, 55, 1280]],
    ['hranice', [1498, null, 1300], [1570, 53, 1300]],
    ['ulice', [1755, null, 1265], [1795, 52, 1265]],
  ],
  routes: [[[1755, 1260], [1755, 1310]]],
});
