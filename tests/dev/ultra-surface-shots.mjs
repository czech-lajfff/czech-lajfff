// Povrchy Ultra (#1345): stejné kamery před změnou a po ní — zblízka, ulice, náměstí, nadhled; den, noc, déšť.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-surface-shots.mjs [složka] [místa]
//   [--quality=ultra|high] [--states=den,nizke,noc,dest,snih]; bez GPU PW_GL=mesa pod xvfb-run
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { STATES, VIEWS, aim } from './lib/ultra-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = pos[0] ?? `test-results/ultra-povrchy/${arg('quality', 'ultra')}`;
const wanted = arg('states', 'den,noc,dest').split(',');
await shootViews({
  prepareView: async (page, name) => {
    const v = VIEWS.find((w) => w.name === name);
    await page.evaluate(aim, v);
    await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000));
    await page.waitForFunction(() => { const l = window.game.city.lamps; return !(l.on.value > 0.02) || l.unlit?.length === 0; }, null, { timeout: 240000 });
  },
  out, only: pos[1]?.split(','), moving: true, settle: 2,
  metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json`,
  states: STATES.filter((s) => wanted.includes(s.label)),
  views: VIEWS.map((v) => [v.name, ...v.from, ...v.to, 0, 0.4]),
});
