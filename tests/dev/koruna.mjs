import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/koruna';
await shootViews({
  out, cols: 2, settle: 0.4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [
    { label: 'poledne', date: '2026-06-15', hour: 12 },
    { label: 'noc', date: '2026-06-15', hour: 22 },
  ],
  views: [
    ['mustek', 50.08437082, 14.42355723, 50.08437981, 14.42406027, -.625302, .08, 12.68061],
    ['namesti', 50.08322960, 14.42493303, 50.08424550, 14.42396888, -.112, .08, 15.2],
  ],
});
