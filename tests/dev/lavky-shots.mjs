// Stejné kamery před změnou a po ní. GAME_URL nastav na odpovídající checkout.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const cameras = [
  ['legii-nastup', -592, 669, -608, 671, 0.10, 8.5],
  ['legii-domek', -615, 660, -604, 671, 0.18, 12],
  ['legii-malostransky-domek', -959, 692, -946, 687, 0.10, 9.5],
  ['stvanice-nastup', 1161.65, -1122.11, 1152.2, -1119.3, -0.08],
  ['hlavkuv-zapad-nastup', 1096.5, -1107.1, 1114, -1107, -0.07, 2.1],
  ['hlavkuv-zapad-breh', 1085, -1099, 1113, -1108, 0.02, 3.2],
  ['hlavkuv-zapad-most', 1123, -1080, 1104, -1108, 0.10, 9.0],
  ['certovka-vychod', -1008, 426, -1020, 424, 0],
  ['certovka-zapad', -1032, 421, -1020, 424, 0],
  ['cyklolavka-nastup', 3198, -2217, 3208, -2220, 0],
  ['plovouci-budova', 2812.5, -1634.2, 2798.2, -1640.5, 0],
];
const only = arg('only', '').split(',').filter(Boolean);
await shootViews({
  views: cameras.map(([name, x, z, tx, tz, pitch, eyeY]) =>
    [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, 0.4, eyeY]),
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/lavky',
  only: only.length ? only : undefined,
});
