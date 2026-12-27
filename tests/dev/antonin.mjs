import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/antonin';
await shootViews({
  out, cols: 1, settle: 0.4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['strossmayerovo', 50.09887202, 14.43381228, 50.09876414, 14.43480438, -0.394757, 0.08, 16.33656],
    ['od-letne', 50.10026625, 14.42814687, 50.09876414, 14.43480438, 0.073, 0.08, 81],
  ],
});
