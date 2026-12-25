// Hroznová, náměstí Na Kampě a můstek u Velkopřevorského náměstí.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const bridge = [-978.8, 148.85];
await checkIprBuildingBatch({
  label: 'ipr-praha1-d3',
  tile: [-2, 0],
  previous: [{ tile: [-3, 0], ridge: [-1283.3, 30.3, 52.9] }],
  views: [
    ['na-kampe', [-893, 7.5, 107], [-929, 16, 131]],
    ['hroznova', [-970, 8, 151], [-940, 16, 131]],
    ['strechy', [-899, 56, 167], [-938, 15, 134]],
  ],
  ridges: [[-927.6, 20.9, 124.8], [-925.6, 17.6, 138.5], [-942.51, 21.9, 126.70]],
  bridge,
  bridgeAsl: 188.50,
  routes: [[[-1006.9, 148], [-998.1, 148.1], [-989.5, 148.35], [-982.8, 148.65], bridge,
    [-974.8, 149.04], [-970.45, 148.3], [-967.3, 147.4], [-959.5, 143], [-954.7, 137.6],
    [-950.4, 121.4], [-946.2, 112.1], [-919.7, 115.5]]],
  entrances: [
    { osm: 1864720139, type: 'restaurant' },
    { osm: 4131919091, type: 'restaurant' },
    { osm: 3007304372, type: 'restaurant' },
    { osm: 6644534615, type: 'shop' },
  ],
});
