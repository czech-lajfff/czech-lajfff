// Pevné snímky hlavních konstrukcí s průnikem do Prahy 2 (B01 úkol 2).
// Základ/větev se pořizují stejným voláním: GAME_URL=... node tests/dev/p2B01BridgeShots.mjs <výstup>.
import { shootViews, pos, arg } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

const view = (name, x, z, tx, tz, pitch, dist, eyeY) => {
  const [lat, lon] = toLatLon(x, z), [tLat, tLon] = toLatLon(tx, tz);
  return [name, lat, lon, tLat, tLon, pitch, dist, eyeY];
};
const views = [
  // Z hladiny/nízkého břehu k mostovce, bez kamery v samotném jízdním pásu.
  view('p2-palackeho-most', -710, 1510, -650, 1630, 0.08, 100, 12),
  view('p2-zeleznicni-most-vysehrad', -560, 2175, -485, 2265, 0.05, 100, 15),
  // Z údolí i z boku Nuselského mostu — kontrola podpěr a navazujícího průjezdu.
  view('p2-nuselsky-most-udoli', 575, 2340, 650, 2420, 0.06, 130, 18),
  view('p2-nuselsky-most-vychod', 820, 2425, 650, 2420, 0.03, 170, 36),
  // Lokální přechody přes Botič a železniční tratě.
  view('p2-folimanka', 945, 2390, 888, 2430, 0.03, 80, 14),
  view('p2-track-crossing-south', 75, 2365, 28, 2325, 0.04, 80, 18),
  view('p2-track-crossing-east', 1150, 2110, 1103, 2157, 0.04, 80, 16),
];
const only = arg('only', '').split(',').filter(Boolean);
await shootViews({
  views,
  states: [{ label: 'den', date: '2026-06-15', hour: 12 }],
  out: pos[0] ?? 'test-results/p2-b01-bridge-shots',
  only: only.length ? only : undefined,
  cols: 1,
  settle: 1,
  weather: 'clear',
});
