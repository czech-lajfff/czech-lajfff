// Srovnání #490/větev: stejný adventní den, stejné počasí a výška kamery.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['letna', 50.096155, 14.42530, 50.096219, 14.425236, 0.10, 0.04],
    ['riegrovy', 50.08028, 14.44284, 50.08021, 14.44290, 0.10, 0.04],
  ],
  states: [{ label: 'advent', date: '2026-12-19', hour: 15.25 }],
  out: pos[0] ?? 'test-results/zimni-zahradky',
  settle: 1.8,
});
