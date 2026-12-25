// Silueta na dálku: pevné oko a počasí, shodné pro OSM i model.
import { shootViews, arg } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

await shootViews({
  views: [['obzor', ...toLatLon(-1100, 510), ...toLatLon(-2270, 144), 0.069, 0.5, 193]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: arg('out', 'test-results/strahov-obzor'),
});
