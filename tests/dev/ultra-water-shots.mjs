// Vltava v úrovni Ultra: stejné kamery před změnou a po ní, ve dne, za soumraku, v noci, v dešti a ve větru.
// Z Karlova mostu k jezu i po proudu, z náplavky, těsně u hladiny a u pilíře, z výšky 150 a 600 m.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-water-shots.mjs [výstupní složka] [filtr míst]
//   [--quality=ultra|high|medium|low] [--states=den,soumrak,noc,dest] [--date=2026-12-22] [--puvodni]; bez GPU PW_GL=mesa pod xvfb-run
import { toLatLon } from '../../tools/lib/proj.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const quality = arg('quality', 'ultra'), date = arg('date', '2026-12-22'), out = pos[0] ?? `test-results/voda/${quality}`;
const states = [
  { label: 'den', date, hour: 12 },
  { label: 'soumrak', date, hour: 16.15 },
  { label: 'noc', date, hour: 19 },
  { label: 'dest', date, hour: 13, weather: 'rain', wet: 1 },
];
const wanted = arg('states', states.map((s) => s.label).join(',')).split(',');
/** [název, odkud x, z, kam x, z (metry od Staroměstského náměstí), pitch, výška oka nad y = 0] */
const views = [
  ['jez-z-mostu', -692, 122, -700, 300, 0.12, 11.5],
  ['proud-z-mostu', -700, 86, -660, -200, 0.1, 11.5],
  ['naplavka', -566, 1440, -760, 1240, 0.05, 4.4],
  ['hrad-nabrezi', -596, 330, -1100, -330, -0.03, 5.2],
  ['hladina', -640, 60, -720, 96, 0.03, 0.9],
  ['pilir', -662, 122, -684, 104, 0.12, 2.6],
  ['vyska-150', -640, 520, -680, 0, 0.5, 150],
  ['vyska-600', -500, 1500, -650, 100, 0.45, 600],
].map(([name, x, z, tx, tz, pitch, eye]) => [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, 0.5, eye]);
await shootViews({
  prepareView: async (page) => {
    // Ultra se zapíná až po překladu shaderů; --puvodni = verze bez podrobné hladiny
    if (quality === 'ultra') {
      await page.waitForFunction(() => window.game.view.ultra, null, { timeout: 600000 });
      if (!process.argv.includes('--puvodni')) await page.waitForFunction(() => window.game.water.mesh.material.name === 'ultra:voda', null, { timeout: 600000 });
    }
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    await page.waitForFunction(() => { const l = window.game.city.lamps; return !(l.on.value > 0.02) || l.unlit?.length === 0; }, null, { timeout: 240000 });
  },
  out, only: pos[1]?.split(','), moving: true, settle: 4,
  metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json`,
  states: states.filter((s) => wanted.includes(s.label)), views,
});
