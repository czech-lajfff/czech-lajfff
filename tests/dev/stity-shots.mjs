// Kamery na ose ulice proti provozovnám doloženým bodem uvnitř obrysu domu.
import { pos, shootViews } from './lib/fixed-views.mjs';
await shootViews({
  out: pos[0] ?? 'test-results/stity', cols: 2,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: [
    ['narodni', 50.08159937, 14.41622813, 50.08169266, 14.41614029, -0.08, 0.1],
    ['karlova', 50.08604484, 14.41447189, 50.08599729, 14.41449236, -0.13, 0.1],
  ],
});
