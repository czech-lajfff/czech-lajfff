// Praha 2 / t_-1_4: A/B pohledů, chůze přes hranu, vstup a fallback IPR.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { shootViews } from './lib/fixed-views.mjs';

const tile = [-1, 4];
const views = [
  ['hotel-front', [-250, null, 2180], [-220, 18, 2160]],
  ['severni-hrana', [-250, 55, 1975], [-225, 22, 2020]],
  ['dalka', [-50, 100, 1940], [-250, 20, 2220]],
  ['letadlo', [-420, 180, 2370], [-250, 20, 2200]],
];
const route = [[-202, 1993.4], [-212, 2010], [-225, 2028]];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const shots = process.argv.find(arg => arg.startsWith('--shots='))?.slice(8) ?? 'test-results/p2-n04/shots';

await checkIprBuildingBatch({
  label: 'p2-n04', tile, previous: [], views, route,
  entrances: [{ osm: 1117494425, type: 'shop' }],
});

if (mode === 'davka' && !noMulti) {
  const ll = ([x, z]) => toLatLon(x, z);
  const states = [
    { label: 'den', date: '2026-06-15', hour: 13 },
    { label: 'noc', date: '2026-06-15', hour: 22 },
  ];
  const fixedViews = [
    ['strecha-z-ulice', ...ll([-260, 2180]), ...ll([-220, 2160]), 0.12, 90, 23],
    ['dalka', ...ll([-50, 1940]), ...ll([-250, 2220]), 0.28, 400, 100],
    ['letadlo', ...ll([-420, 2370]), ...ll([-250, 2200]), 0.32, 260, 180],
  ];
  await shootViews({ views: fixedViews, states, out: shots, cols: 2, weather: 'clear', moving: false });
}
