// Shodné kamery před změnou a po ní. Použití: node tests/dev/jiraskuv-schody-shots.mjs VÝSTUP --quality=ultra.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/jiraskuv-schody';
const daylight = { label: 'den', date: '2026-06-15', hour: 13 };
const dark = { label: 'noc', date: '2026-06-15', hour: 22 };
const states = process.argv.includes('--night') ? [dark] : [daylight];
const views = [
  ['pata', -535.7, 1248.5, -531.7, 1264.6, -.07, 4.95],
  ['chodnik', -533.45, 1276, -532.7, 1265, .15, 8.82],
  ['protibrehu', -862, 1298, -532, 1266, .003, 6.7],
].map(([name, x, z, tx, tz, pitch, y]) => [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, .4, y]);

await shootViews({ views, states, out, only: arg('only', '').split(',').filter(Boolean).length
  ? arg('only', '').split(',') : undefined, metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json` });
