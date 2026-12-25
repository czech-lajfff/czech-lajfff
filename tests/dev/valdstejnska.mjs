import { arg, shootViews } from './lib/fixed-views.mjs';

// Pevná osa od Venušiny kašny k lodžii a pohled mezi řadami soch.
await shootViews({
  views: [
    ['sala', 50.08986, 14.40661, 50.089903, 14.4061, -0.16, 0.3],
    ['osa', 50.089949, 14.40736, 50.089933, 14.40682, -0.015, 0.3],
  ],
  states: [{ label: 'leto', date: '2026-06-15', hour: 13 }],
  out: arg('out', 'test-results/valdstejnska'),
});
