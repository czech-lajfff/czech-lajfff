// Parter z výšky očí, napříč ulicí: stejný pohled v poledne a po setmění (#209).
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/parter',
  states: [{ label: 'den', date: '2026-10-10', hour: 13 }, { label: 'noc', date: '2026-10-10', hour: 20 }],
  views: [
    ['celetna', 50.08714, 14.42424, 50.08722, 14.42413, 0.015, 0.08],
    ['manesova', 50.077201, 14.440128, 50.07713, 14.44001, 0.015, 0.08],
    ['delnicka', 50.10322, 14.4488, 50.10332, 14.44900, 0.015, 0.08],
  ],
});
