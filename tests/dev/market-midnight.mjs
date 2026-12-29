// Vánoční trh při simulaci otevřené přes půlnoc: 27. → 28. 11. se objeví i s kolizí stánků, 6. → 7. 1. zmizí a místo
// po stánku je volné; v červnu se trh vůbec nestaví. Čas se posouvá posunem Date.now, hodiny zůstávají skutečné.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/market-midnight.mjs [adresář pro snímky]
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { checkQuality } from '../lib/fixed-scene.mjs';
import { waitGameProgress } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/market-midnight';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [], fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };

/** Nová stránka v daný okamžik (UTC). */
const open = async (start) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript((start) => {
    const Real = Date;
    window.__skew = start - Real.now();
    window.Date = class extends Real {
      constructor(...args) { if (args.length) super(...args); else super(Real.now() + window.__skew); }
      static now() { return Real.now() + window.__skew; }
    };
  }, start);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('mode', 'sports');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await waitGameProgress(page, { timeout: 240_000 * T });
  await checkQuality(page, 'medium');
  await page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(12, 22, Math.PI);
  });
  await page.waitForFunction(() => window.game.world.isAreaLoaded(0, 0, 300) && window.game.world.pendingApply === 0, null, { timeout: 120_000 * T });
  return page;
};
const state = (page) => page.evaluate(() => {
  const g = window.game, m = g.landmarks.market, t = g.time.today;
  // Kolizi mají jen stěny stánku, proto se zkouší bod na jeho čelní stěně.
  const hits = m ? m.stalls.filter((s) => { const f = s.length / 2 - 0.15; return g.collision.resolve(s.x + Math.sin(s.heading) * f, s.z + Math.cos(s.heading) * f, 0.35, s.y).hit; }).length : 0;
  return { live: g.time.live, date: `${t.d}. ${t.m}. ${t.y}`, clock: +g.time.hours.toFixed(3), built: !!m, shown: !!m?.shown(), stalls: m?.stalls.length ?? 0, hits };
});
/** Posune hodiny těsně před půlnoc a nechá ji skutečně proběhnout. */
const midnight = async (page) => {
  await page.evaluate(() => { window.__skew += (86400 - 6 - window.game.time.seconds) * 1000; });
  const day = await page.evaluate(() => window.game.time.today.d);
  await page.waitForFunction((d) => window.game.time.today.d !== d && window.game.time.seconds > 3, day, { timeout: 120_000 * T });
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
};

try {
  let page = await open(Date.UTC(2026, 10, 27, 11));
  let s = await state(page);
  check('27. 11. je trh připravený, ale skrytý a bez kolizí', s.live && s.built && !s.shown && s.hits === 0, JSON.stringify(s));
  // Kdo stojí na místě budoucího stánku, nesmí v něm uvíznout.
  await page.evaluate(() => { const g = window.game, p = g.landmarks.market.stalls[0]; g.player.spawn(p.x + 0.4, p.z + 0.4, 0); });
  await midnight(page);
  s = await state(page);
  check('28. 11. po půlnoci trh stojí i s kolizí', s.live && s.shown && s.hits === s.stalls && s.stalls > 0, JSON.stringify(s));
  const stuck = await page.evaluate(() => { const g = window.game, p = g.player.pos; return { hit: g.collision.resolve(p.x, p.z, 0.3, p.y).hit, x: +p.x.toFixed(2), z: +p.z.toFixed(2) }; });
  check('postava nezůstala ve stánku', !stuck.hit, JSON.stringify(stuck));
  await page.screenshot({ path: `${out}/2026-11-28.png` });
  await page.close();

  page = await open(Date.UTC(2027, 0, 6, 11));
  s = await state(page);
  check('6. 1. trh stojí i s kolizí', s.live && s.shown && s.hits === s.stalls && s.stalls > 0, JSON.stringify(s));
  await page.screenshot({ path: `${out}/2027-01-06.png` });
  await midnight(page);
  s = await state(page);
  check('7. 1. po půlnoci trh zmizel i s kolizí', s.live && s.built && !s.shown && s.hits === 0, JSON.stringify(s));
  await page.screenshot({ path: `${out}/2027-01-07.png` });
  await page.close();

  page = await open(Date.UTC(2027, 5, 15, 10));
  s = await state(page);
  check('v červnu se trh nestaví', s.live && !s.built, JSON.stringify(s));
  await page.close();
} finally {
  await browser.close();
}
check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 5).join(' | '));
if (fails.length) process.exitCode = 1;
