import { toLatLon } from '../../tools/lib/proj.mjs';
import { arg, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [['pruceli', ...toLatLon(-2173, -186), ...toLatLon(-2134, -196), -0.22, 0.1]],
  states: [{ label: 'odpoledne', date: '2026-06-15', hour: 15 }],
  out: arg('out', 'test-results/loreta'),
});
