// Řazení před světly, vyhrazené pruhy a kontrolní záběr u trati. Jména a orientace podle cest OSM.
// GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/lane-paint-shots.mjs [adresář] [místo]
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/znaceni', only: pos[1]?.split(','), cols: 2,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: [
    ['zitna', 50.0774714, 14.4217929, 50.0774780, 14.4216675, 0.30, 0.08],
    ['evropska', 50.0951909, 14.3439793, 50.0952012, 14.3440372, 0.38, 0.08],
    ['vinohradska', 50.0785471, 14.4735596, 50.0785417, 14.4734341, 0.30, 0.08],
    ['cyklopruh', 50.0773207, 14.4258269, 50.0773227, 14.4257669, 0.36, 0.08],
    ['narodni', 50.08172, 14.41690, 50.08229, 14.41885, 0.25, 4],
    ['parkovani', 50.0445707, 14.4437457, 50.0445338, 14.4438070, 0.35, 0.08],
  ],
});
