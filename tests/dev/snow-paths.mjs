// Kamery 11 a 14 z auditu #415, plná pokrývka po sněžení.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/snow-paths',
  states: [{ label: 'snih', date: '2027-01-15', hour: 13, snow: 1 }],
  views: [
    ['11-malostranske', 50.088, 14.4045, 50.0882, 14.4031, -0.1, 0.4],
    ['14-kampa', 50.08425, 14.4081, 50.083, 14.40835, 0.03, 0.4],
  ],
});
