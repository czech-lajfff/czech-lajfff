// Zasněžená Praha v Ultra ze stejných kamer: trh na Staroměstském náměstí, Václavské náměstí, Vltava s Karlovým mostem, most s Hradem a náměstí z výšky.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-winter-shots.mjs [složka] [místa]
//   [--quality=ultra|high] [--states=den,snezeni,1630,1640,1650,noc]; bez GPU PW_GL=mesa pod xvfb-run
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const date = '2026-12-24', out = pos[0] ?? `test-results/zima/${arg('quality', 'ultra')}`;
const states = [ // Slunce zapadá v 16.03, od 16.30 je modrá hodina
  { label: 'den', date, hour: 12, snow: 1 },
  { label: 'snezeni', date, hour: 13, weather: 'snow', snow: 1 },
  { label: '1624', date, hour: 16.4, snow: 1 },
  { label: '1630', date, hour: 16.5, snow: 1 },
  { label: '1640', date, hour: 16.667, snow: 1 },
  { label: '1650', date, hour: 16.833, snow: 1 },
  { label: 'noc', date, hour: 18.5, weather: 'snow', snow: 1 },
];
const wanted = arg('states', states.map((s) => s.label).join(',')).split(',');
/** [název, odkud, výška, kam, výška]; výšky nad hladinou pod Staroměstským jezem */
const cameras = [
  ['trh', [50.08725, 14.42085], 9.6, [50.0876, 14.4226], 19],
  ['vaclavske', [50.0821, 14.42625], 14.8, [50.079, 14.4309], 36],
  ['vltava', [50.0852, 14.41265], 3.2, [50.0873, 14.4095], 9],
  ['most', [50.08645, 14.4117], 11.7, [50.0898, 14.4000], 62],
  ['vyska', [50.0861, 14.4192], 72, [50.08765, 14.42175], 14],
];
// stavba okolí a lampy v malém okně: bez GPU je snímek v plném rozlišení o řád pomalejší
const full = { width: Number(process.env.DAILY_WIDTH ?? 1280), height: Number(process.env.DAILY_HEIGHT ?? 720) }, small = { width: 320, height: 180 };
await shootViews({
  setupPage: (page) => page.setViewportSize(small),
  prepareView: async (page, name, state) => {
    await page.setViewportSize(small);
    const [, from, h, to, th] = cameras.find((c) => c[0] === name);
    if (arg('quality', 'ultra') === 'ultra') await page.waitForFunction(() => window.game.view.ultra, null, { timeout: 600000 });
    await page.evaluate(([a, h, b, th]) => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(a[0], h, a[1]); g.camera.lookAt(b[0], th, b[1]); };
      g.player.avatar.root.visible = false;
    }, [toLocal(...from), h, toLocal(...to), th]);
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    await page.waitForFunction(() => { const l = window.game.city.lamps; return !(l.on.value > 0.02) || l.unlit?.length === 0; }, null, { timeout: 1200000 });
    // posun hodin mezi stavy nechá sníh roztát: pokrývku nastavit znovu
    await page.evaluate((snow) => { const w = window.game.city.weather; w.snowCover = snow; w.wet = 0; }, state.snow);
    // podrobné modely památek se staví postupně
    await page.waitForFunction(() => window.game.ultraLandmarks?.pending !== true, null, { timeout: 1200000 });
    await page.setViewportSize(full);
  },
  out, only: pos[1]?.split(','), moving: true, settle: 0.3, metricsPath: `${out}/mereni.json`, diagnosticsPath: `${out}/chyby.json`,
  states: states.filter((s) => wanted.includes(s.label)),
  views: cameras.map(([name, from, , to]) => [name, ...from, ...to, 0, 0.4]),
});
