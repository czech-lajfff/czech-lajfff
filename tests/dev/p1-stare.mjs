// Původní kamery #595. Pro základ bez střech D4 použijte --mode=main.
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

await checkIprBuildingBatch({
  label: 'p1-stare',
  tile: [-1, 0],
  previous: [{ tile: [-2, 0], ridge: [-927.6, 20.9, 124.8] }],
  views: [
    ['rytirska', [-52, null, 400], [-39, 22, 376]],
    ['hrana', [4, 24, 369], [-40, 25, 374]],
    ['strechy', [-12, 62, 385], [-31, 21, 363]],
  ],
  ridges: iprRidges['-1,0'],
  routes: [
    [[-54, 378], [-30, 350.5], [-14, 332]], // V Kotcích
    [[-40, 396], [-20, 375.5], [0, 355.4], [6, 349.4]], // Rytířská přes x = 0
  ],
  entrances: [{ osm: 13659159850, type: 'fast_food' }],
});
