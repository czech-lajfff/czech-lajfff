import { shootViews, pos } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

await shootViews({
  views: [
    ['pruceli', ...toLatLon(-1392, -397), ...toLatLon(-1359, -407), -0.29, 0.1],
    ['veze', ...toLatLon(-1478, -346), ...toLatLon(-1331, -419), 0.31, 0.1, 150],
    ['zvonice', ...toLatLon(579, 315), ...toLatLon(627, 265), -0.37, 0.1],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 15 }],
  out: pos[0] ?? 'test-results/jiri-jindrisska',
});
