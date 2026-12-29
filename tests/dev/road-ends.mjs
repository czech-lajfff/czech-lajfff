// Stejné kamery před změnou a po ní. GAME_URL=… node tests/dev/road-ends.mjs výstup
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const cameras = [
  // jméno, oko x z y, cíl x z y
  ['jizni', 2873, 5563, 52.2, 2902, 5562, 51.4],
  ['kvetna', 3112, 5054, 69, 3140, 5071, 64.3],
  ['barrandov', -1813, 5745, 65.5, -1841, 5749, 64.1],
  ['zabehlicka', 4101, 3493, 36.6, 4125, 3498, 36.4],
  ['spojovaci', 4517, -1669, 18, 4553, -1642, 17.6],
  ['liben-koleje', 4506, -1648, 26, 4556, -1644, 22.4],
];
await shootViews({
  views: cameras.map(([name, x, z, y, tx, tz, ty]) =>
    [name, ...toLatLon(x, z), ...toLatLon(tx, tz), Math.atan2(y - ty, Math.hypot(tx - x, tz - z)), 0.1, y]),
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/road-ends',
  only: pos[1]?.split(','),
  cols: 2,
});
