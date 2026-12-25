// Povrchy #211: pevná kamera v létě, z výšky očí i letu (250 m nad terénem).
import { pos, shootViews } from './lib/fixed-views.mjs';
await shootViews({
  out: pos[0] ?? 'test-results/plochy', only: pos[1]?.split(','),
  states: [{ label: 'leto', date: '2026-06-15', hour: 13 }],
  views: [
    ['bubny', 50.10355, 14.43858, 50.1042, 14.43795, 0.53, 38],
    ['masarykovo', 50.08805, 14.43908, 50.08776, 14.4375, 0.52, 36],
    ['liben-areal', 50.11068, 14.46517, 50.11045, 14.4667, 0.85, 110],
    ['liben-zahradky', 50.10769, 14.46384, 50.1080, 14.465, 0.85, 95],
    ['let-250', 50.1025, 14.4390, 50.105, 14.4370, 0.84, 334],
  ],
});
