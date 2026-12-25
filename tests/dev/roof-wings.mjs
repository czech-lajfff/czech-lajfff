import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/kridla',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['trznice', 50.08499, 14.42108, 50.08418, 14.42177, 0.45, 0.08, 77],
    ['rytirska', 50.08442531, 14.42152357, 50.08432642, 14.42167728, -0.55, 0.08, 10.85],
  ],
});
