import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/okna-kridel';
await shootViews({
  out, cols: 2, settle: 0.4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['cihelna-ulice', 50.0463586, 14.4239633, 50.0465586, 14.4240216, -0.1774266, 0.08, 52.0320332],
    ['cihelna-shora', 50.046318, 14.4236062, 50.0466165, 14.4240737, 0.85, 0.08, 94],
    ['nekazanka-ulice', 50.0849185, 14.4288229, 50.0850955, 14.4284951, -0.4, 0.08, 11.217269],
    ['nekazanka-shora', 50.0853267, 14.4289232, 50.0850542, 14.4283572, 0.85, 0.08, 88],
    ['petynka-ulice', 50.0888062, 14.3789594, 50.0890208, 14.3789302, -0.42843, 0.08, 98.2072618],
    ['petynka-shora', 50.0886621, 14.3789692, 50.0890809, 14.3789256, 0.85, 0.08, 150.3],
  ],
});
