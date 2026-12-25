// Hodinová mzda při pomalém vykreslování (#201): krátká práce při 5 snímcích za sekundu dá výplatu podle hodin s rozpisem a navigace při ní mlčí.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/wage-clock.mjs [VÝSTUP] [--job=leaflets|upkeep|stall]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const RATE = { leaflets: 200, upkeep: 160, stall: 150 };
const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/wage-clock';
const job = process.argv.find(a => a.startsWith('--job='))?.split('=')[1] ?? 'stall';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 12, 12, 10]); // sobota 11 h, všechny brigády mají otevřeno
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window);
    let last = 0;
    window.slow = false;
    window.requestAnimationFrame = fn => !window.slow ? raf(fn) : window.setTimeout(() => raf(fn), Math.max(0, last + 200 - performance.now()));
    const tick = () => { last = performance.now(); raf(tick); };
    raf(tick);
  });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => window.game?.canTravel && window.game.started && window.game.roads.graph, null, { timeout: 180_000 });
  await clearWeather(page);
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('[data-a="jobs"]').click();
  await page.locator(`[data-a="jobs-start"][data-v="${job}"]`).click();
  const result = await page.evaluate(async (job) => {
    const g = window.game, wait = ms => new Promise(r => setTimeout(r, ms)), before = g.economy.money;
    g.togglePhone(false);
    window.slow = true;
    const notices = [], spoken = [], heard = [], voice = window.speechSynthesis;
    const notify = g.hud.notify.bind(g.hud), say = voice?.speak?.bind(voice);
    g.hud.notify = (text, ...rest) => { notices.push(String(text)); return notify(text, ...rest); };
    let working = false, frames = 0, started = null, end = null;
    if (say) voice.speak = u => { if (working) spoken.push(u.text); say(u); };
    const count = () => { frames++; window.requestAnimationFrame(count); };
    count();
    const from = performance.now();
    for (let i = 0; i < 4; i++) {
      const m = g.maps.waypoint;
      if (g.jobs.shift?.job !== job || !m) throw Error('Chybí cíl ' + (i + 1));
      g.player.spawn(m.x, m.z);
      started ??= g.time.abs;
      let use;
      for (let k = 0; k < 100 && !(use = g.offers.find(o => o.key === 'KeyE')); k++) await wait(100);
      if (!use) throw Error('Chybí nabídka práce');
      use.action();
      await wait(600);
      working = true;
      while (g.jobs.shift?.job === job && g.jobs.shift.done === i) {
        const nav = document.querySelector('#nav-panel');
        if (g.jobs.shift.work !== null && nav && !nav.classList.contains('hidden')) heard.push(nav.textContent);
        end = g.time.abs;
        await wait(100);
      }
      working = false;
    }
    const seconds = performance.now() - from;
    return { clock: end - started, pay: g.economy.money - before, fps: frames / seconds * 1000, notices, spoken, heard, shift: g.jobs.shift };
  }, job);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/vyplata-${job}.jpg`, type: 'jpeg', quality: 88 });
  console.log(JSON.stringify(result));
  const due = result.clock * RATE[job] / 3600;
  assert.ok(result.fps > 2 && result.fps < 6, `snímků za sekundu ${result.fps}`);
  assert.equal(result.shift, null);
  assert.ok(Math.abs(result.pay - due) <= 1, `výplata ${result.pay} Kč, podle hodin náleží ${due.toFixed(1)} Kč`);
  assert.ok(result.notices.some(n => n.includes(`× ${RATE[job]}`) && n.includes('Kč/h')), 'výplata ukazuje čas a sazbu');
  assert.deepEqual(result.heard, [], 'navigace při práci na místě nic neukazuje');
  assert.deepEqual(result.spoken, [], 'navigace při práci na místě nemluví');
  assert.deepEqual(errors, []);
  console.log(`✓ ${job}: ${result.clock.toFixed(0)} s, ${result.pay} Kč, náleží ${due.toFixed(1)} Kč při ${result.fps.toFixed(1)} snímku za sekundu`);
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
