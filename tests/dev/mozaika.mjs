import { shootViews, pos } from './lib/fixed-views.mjs';

await shootViews({
  views: [['hastalske', 50.091389, 14.424639, 50.0912, 14.42478, 0.67, 0.08],
    ['na-prikope', 50.08563, 14.42550, 50.08552, 14.42570, 0.67, 0.08]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/mozaika',
});
