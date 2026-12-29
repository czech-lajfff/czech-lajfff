// Oblečení lidí podle teploty ve hře: chodci, sedící a fronta v 0, 10 a 25 °C, skok z června do prosince a ochlazení za běhu.
// Použití: GAME_URL=http://localhost:5174/ PW_GL=mesa xvfb-run -a node tests/dev/season-clothes.mjs [výstupní složka] [--measure: jen měření bez kontrol]
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2]?.startsWith('--') ? undefined : process.argv[2], measure = process.argv.includes('--measure');
const dir = out ?? 'test-results/season-clothes';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await fixClock(page, [2026, 12, 10]);
await page.goto(new URL('/?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href, { waitUntil: 'domcontentloaded', timeout: 240000 });
await checkRenderer(page); await startGame(page, { buttonTimeout: 240000 });
let failed = false;
const check = (ok, text) => { console.log(`${ok ? '✓' : measure ? '–' : '✗'} ${text}`); if (!ok && !measure) failed = true; };
await page.addStyleTag({ content: '#hud, #minimap, #hud-prompt, #hud-notify, #first-start, .hud { visibility: hidden !important; }' });
// Staroměstské náměstí, pohled na orloj a Týn; počasí a teplota pevné
const scene = (date, hour, temp, fresh) => page.evaluate(({ date, hour, temp, fresh }) => {
  const g = window.game, w = g.city.weather;
  g.city.realWeather = false; g.time.setDate(...date); g.time.seconds = hour * 3600; w.force('clear', 999, true); w.snowCover = w.wet = 0;
  Object.defineProperty(w, 'temp', { configurable: true, enumerable: true, get: () => temp, set() {} });
  g.peds.density = 1.6; g.peds.densityLimit = 180;
  if (!g.__placed) { g.player.spawn(-18, 14, 0.4); g.rig.yaw = 0.4; g.rig.pitch = 0.12; g.rig.snap(); g.player.avatar.root.visible = false; g.__placed = true; }
  // jako právě spuštěná hra: nikdo, kdo by si pamatoval jiné počasí
  if (fresh) { g.peds.retainPeds(() => false); g.seated.clear(); g.queues.group.clear(); g.queues.members = []; g.queues.from = undefined; }
}, { date, hour, temp, fresh });
const count = () => page.evaluate(() => {
  const g = window.game, sum = (list) => {
    const n = (f) => list.filter((p) => f(p.look.outfit)).length;
    return { lidi: list.length, bunda: n((o) => o.top === 'jacket' || o.top === 'coat'), kalhoty: n((o) => o.bottom === 'trousers'), cepice: n((o) => o.winter), kratke: n((o) => o.bottom === 'shorts' || o.bottom === 'dress') };
  };
  return { chodci: sum(g.peds.list), sedici: sum(g.seated.list), fronta: sum(g.queues.group.list), vsichni: sum([...g.peds.list, ...g.seated.list, ...g.queues.group.list]) };
});
const sim = (s) => waitForSim(page, s, Math.max(30_000, (s) * 6000));
const pct = (c, k) => c.vsichni[k] / c.vsichni.lidi * 100;
const DEC = [2026, 12, 10], OCT = [2026, 10, 10], JUN = [2026, 6, 15];
for (const [temp, date] of [[0, DEC], [10, OCT], [25, JUN]]) {
  await scene(date, 12, temp, true); await sim(14);
  const c = await count();
  console.log(`${temp} °C`, JSON.stringify(c));
  check(c.vsichni.lidi >= 100, `${temp} °C: ${c.vsichni.lidi} lidí`);
  if (temp === 0) check(pct(c, 'bunda') === 100 && pct(c, 'kratke') === 0 && pct(c, 'kalhoty') === 100 && pct(c, 'cepice') === 100, `0 °C: bunda nebo kabát ${pct(c, 'bunda').toFixed(0)} %, čepice ${pct(c, 'cepice').toFixed(0)} %`);
  if (temp === 10) check(pct(c, 'bunda') > 50 && pct(c, 'kratke') < 2, `10 °C: bunda nebo kabát ${pct(c, 'bunda').toFixed(0)} %`);
  if (temp === 25) check(pct(c, 'bunda') < 5, `25 °C: bunda nebo kabát ${pct(c, 'bunda').toFixed(0)} %`);
}
// skok z června do prosince: lidé z léta se převléknou hned
await scene(DEC, 12, 0, false); await sim(4);
const jump = await count();
console.log('červen → prosinec', JSON.stringify(jump));
check(pct(jump, 'bunda') === 100 && pct(jump, 'kalhoty') === 100 && pct(jump, 'cepice') === 100, `po změně data má bundu nebo kabát ${pct(jump, 'bunda').toFixed(0)} %`);
await page.screenshot({ path: `${dir}/prosinec-po-cervnu.png` });
// ochlazení bez skoku v čase: v záběru se nikdo nepřevlékne před očima
await scene(JUN, 12, 25, true); await sim(8);
const cool = await page.evaluate(async () => {
  const g = window.game, { outOfView } = await import('/src/people/wardrobe.ts').catch(() => ({ outOfView: null }));
  if (!outOfView) return null;
  let swapped = 0, shown = 0;
  const all = () => [...g.peds.list, ...g.seated.list, ...g.queues.group.list], looks = new Map(all().map((p) => [p, p.look]));
  Object.defineProperty(g.city.weather, 'temp', { configurable: true, enumerable: true, get: () => 0, set() {} });
  for (let i = 0; i < 12; i++) {
    await g.waitSim(0.25);
    // menší koule než ve hře: chodec na kraji záběru se mezi kontrolami mohl posunout
    const unseen = outOfView(g.camera, 0.4);
    for (const p of all()) if (looks.has(p) && looks.get(p) !== p.look) { swapped++; if (!unseen(p.x, p.y, p.z)) shown++; looks.set(p, p.look); }
  }
  const unseen = outOfView(g.camera, 4), left = all().filter((p) => unseen(p.x, p.y, p.z) && ['tshirt', 'shirt'].includes(p.look.outfit.top)).length;
  return { swapped, shown, left, kept: all().filter((p) => !unseen(p.x, p.y, p.z) && looks.has(p) && p.look.outfit.top === 'tshirt').length };
});
if (cool) {
  console.log('ochlazení z 25 na 0 °C', JSON.stringify(cool));
  check(cool.swapped > 20 && cool.shown === 0 && cool.left === 0, 'převlékli se jen lidé mimo záběr');
}
check(!errors.length, `bez chyb v konzoli (${errors.slice(0, 3).join(' | ')})`);
await browser.close();
process.exit(failed ? 1 : 0);
