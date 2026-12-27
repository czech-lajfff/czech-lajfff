import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/florenc-museum';
await shootViews({
  out, cols: 2, settle: 0.4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [
    { label: 'poledne', date: '2026-06-15', hour: 12 },
    { label: 'noc', date: '2026-06-15', hour: 22 },
  ],
  views: [
    ['florenc', 50.0905554773, 14.4381625896, 50.0900610097, 14.43847, -.232081, .08, 6.53767],
    ['florenc-dalka', 50.0908803603, 14.4373831557, 50.0900892121, 14.4384311459, .052, .08, 24],
  ],
});
