// Pohled přes fontánu a šikmý pohled podél západní arkády.
import { shootViews, pos } from './lib/fixed-views.mjs';
await shootViews({
  views: [
    ['zahrada', 50.09359, 14.40446, 50.09370, 14.40533, -0.105, 0.1],
    ['ochoz', 50.09336, 14.40502, 50.09372, 14.40526, -0.13, 0.1],
    ['svah', 50.09360, 14.40655, 50.09369, 14.40536, 0.1, 0.1],
    ['fontana', 50.093635, 14.404690, 50.093619, 14.404818, -0.07, 0.1],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 15 }],
  out: pos[0] ?? 'test-results/letohradek',
});
