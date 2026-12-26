import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/terasy';
await shootViews({
  out, cols: 2, settle: 0.4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['delnicka-ulice', 50.1031377, 14.4508605, 50.1033523, 14.4508314, -0.5959581, 0.08, 4.8027393],
    ['delnicka-shora', 50.1029929, 14.4508509, 50.1034219, 14.4508324, 0.85, 0.08, 64.7],
    ['delnicka-zapad-ulice', 50.1031103, 14.4478396, 50.1033055, 14.4476982, -0.5873439, 0.08, 5.5433149],
    ['delnicka-zapad-shora', 50.1029461, 14.4477177, 50.103372, 14.4477142, 0.85, 0.08, 65],
    ['marjankou-ulice', 50.0846236, 14.3720595, 50.0844176, 14.3722444, -0.4740551, 0.08, 125.5352346],
    ['marjankou-shora', 50.0847737, 14.3721666, 50.0843678, 14.3722597, 0.85, 0.08, 181.5],
    ['petynka-ulice', 50.0888062, 14.3789594, 50.0890208, 14.3789302, -0.42843, 0.08, 98.2072618],
    ['petynka-shora', 50.0886621, 14.3789692, 50.0890809, 14.3789256, 0.85, 0.08, 150.3],
  ],
});
