import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/prasna-strecha';
await shootViews({
  out, cols: 2, settle: 0.6,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['od-namesti', 50.0871404, 14.4283565, 50.0872429, 14.4277668, -0.75, 0.08, 11],
    ['nad-celetnou', 50.0870325, 14.4273783, 50.0872429, 14.4277668, 0.16, 0.08, 63],
  ],
});
