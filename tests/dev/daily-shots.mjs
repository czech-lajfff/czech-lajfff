// Sada denních srovnávacích snímků: stejné kamery, poledne a noc, jasno, kvalita medium nebo podle --quality.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/daily-shots.mjs <výstupní-složka> [--quality=ultra]
import { join } from 'node:path';
import { DAILY_STATES, DAILY_VIEWS } from './lib/daily-views.mjs';
import { arg, shootViews } from './lib/fixed-views.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';

let ultraReady = arg('quality', 'medium') !== 'ultra';
const out = process.argv[2] ?? 'test-results/daily-showcase/screenshots';
await shootViews({
  views: DAILY_VIEWS,
  states: DAILY_STATES,
  out,
  cols: 3,
  weather: 'clear',
  moving: false,
  settle: 1,
  prepareView: async (page) => {
    if (ultraReady) return;
    ultraReady = true;
    const missing = await waitForUltra(page);
    if (missing.length) console.error(`Ultra: nenačetlo se ${missing.join(', ')}`);
  },
  metricsPath: join(out, 'render-stats.json'),
  diagnosticsPath: join(out, 'diagnostics.json'),
});
