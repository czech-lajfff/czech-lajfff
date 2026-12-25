import { shootViews, pos } from './lib/fixed-views.mjs';

await shootViews({
  views: [['vinohradska', 50.07824, 14.46915, 50.07831, 14.47038, 0.24, 0.08]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/koleje-povrch',
});
