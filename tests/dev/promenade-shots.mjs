import { shootViews, pos } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/naplavky',
  states: [{ label: 'den', date: '2026-09-15', hour: 14 }],
  views: [
    ['rasinovo', 50.07048, 14.41374, 50.07147, 14.41395, .09, .4, 8.5],
    ['kampa', 50.08326, 14.40889, 50.08272, 14.40824, .10, .4, 5.2],
  ],
});
