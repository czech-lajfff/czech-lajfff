import { shootViews, pos } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/nabrezi',
  states: [{ label: 'den', date: '2026-09-15', hour: 14 }],
  views: [
    ['smetanovo', 50.08210, 14.41286, 50.0847, 14.41308, 0.1, 0.4],
    ['most-legii', 50.08137, 14.41195, 50.0823, 14.4129, 0.08, 0.4],
    ['od-jezu', 50.08404, 14.41286, 50.08340, 14.41318, 0.02, 0.4],
  ],
});
