import { shootViews, arg } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

await shootViews({
  views: [
    ['vez', ...toLatLon(-323, 116), ...toLatLon(-344.65, 93.75), -0.33, 0.5, 47],
    ['krizovnicka', ...toLatLon(-478, 114), ...toLatLon(-467, 101), -0.16, 0.5, 12],
    ['karlova', ...toLatLon(-354, 160), ...toLatLon(-332, 151), -0.12, 0.5, 13],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: arg('out', 'test-results/klementinum'),
});
