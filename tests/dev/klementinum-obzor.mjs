// Silueta na dálku: pevné oko a počasí, shodné pro OSM i model.
import { shootViews, arg } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

await shootViews({
  views: [['obzor', ...toLatLon(-660, 40), ...toLatLon(-345, 94), 0.025, 0.5, 66]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: arg('out', 'test-results/klementinum-obzor'),
});
