// Prohlídka přes telefon a F, chůze přes vstup hráče, uložení za pochodu a pokračování po reloadu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 900, height: 600 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'low');
url.searchParams.set('lang', 'cs');
const timeout = 60_000 * T;
const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout });
const click = a => page.locator(`#phone button[data-a="${a}"]`).click({ timeout });
const press = code => page.evaluate(code => window.game.input.press(code), code);
const frame = s => waitForSim(page, s, Math.max(30_000, s * 6000));
const read = () => page.evaluate(() => {
  const g = window.game;
  return { m: g.guide.mission, tourists: g.guide.group.size, money: g.economy.money, line: g.missions.panel() };
});
const boot = async () => {
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300_000 });
  await clearWeather(page);
  await wait(() => window.game.started && window.game.world.pendingApply === 0 && !window.game.terrain.uploading);
};
const walk = (target, sprint = false, untilCommentary = false) => page.evaluate(async ({ target, sprint, untilCommentary }) => {
  const g = window.game, p = g.player.pos, input = g.input;
  g.rig.follow = false;
  input.setVirtual('KeyW', 1);
  if (sprint) input.setVirtual('ShiftLeft', 1);
  const started = g.simTime, real = performance.now();
  try {
    while (Math.hypot(target.x - p.x, target.z - p.z) > 0.6) {
      if (untilCommentary && g.guide.mission.progress > 0) break;
      if (!g.guide.active || g.simTime - started > 55 || performance.now() - real > 600_000)
        throw new Error(`Nedošel k bodu: ${p.x}, ${p.z}; ${g.guide.mission.state}/${g.guide.mission.failure}; simulace ${(g.simTime - started).toFixed(1)} s, skutečně ${((performance.now() - real) / 1000).toFixed(0)} s`);
      g.rig.yaw = Math.atan2(target.x - p.x, target.z - p.z);
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  } finally { input.setVirtual('KeyW', 0); input.setVirtual('ShiftLeft', 0); }
}, { target, sprint, untilCommentary });

try {
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await boot();
  const stops = await page.evaluate(async () => (await import('/src/missions/guideLogic.ts')).GUIDE_STOPS);
  const [orloj, hus, tyn] = stops;
  await press('KeyP');
  await click('guide');
  assert.match(await page.locator('#phone').innerText(), /Proveď čtyři návštěvníky/);
  await click('guide-meet');
  await wait(() => !window.game.phone.open && window.game.maps.waypoint?.label.includes('srazu'));
  // Test přeskočí pouze cestu na sraz, nikoli pohyb během prohlídky.
  await page.evaluate(({ x, z }) => window.game.player.spawn(x, z, 0), orloj);
  await wait(() => document.getElementById('hud-prompt').textContent.includes('Zahájit prohlídku'));
  await press('KeyF');
  await wait(() => window.game.guide.mission.progress > 0);
  const start = await read();
  assert.equal(start.tourists, 4);
  assert.match(start.line, /Orloj z roku 1410/);
  await wait(() => window.game.guide.mission.step === 1);
  console.log('✓ sraz, čtyři turisté, výklad u orloje');

  // Rychle popoběhnout na druhé zastavení; poslední turista zůstane za hráčem.
  const spur = { x: orloj.x + (hus.x - orloj.x) * 0.44, z: orloj.z + (hus.z - orloj.z) * 0.44 };
  await walk(spur, true);
  await wait(() => window.game.guide.mission.roughEvents > 0);
  const travelling = await read();
  assert.equal(travelling.m.step, 1);
  assert.match(travelling.line, /Počkej na skupinu/);
  const saved = await page.evaluate(() => {
    const g = window.game;
    if (!g.save()) throw new Error('Zápis save selhal');
    const save = JSON.parse(localStorage.getItem('prague-life-save'));
    const { guide } = save.jobs;
    // Simulace přesného formátu původní větve: obě pole byla nahoře, bez obálky jobs.
    const courier = { deliveries: 3, earned: 120, ratingSum: 13, last: { stars: 4, reward: 38 } };
    delete save.jobs;
    return { ...guide.active, courier, legacy: { ...save, guide, courier } };
  });
  assert.equal(saved.step, 1);
  // Při odchodu by pagehide přepsal ručně vložený save; vložit až v novém dokumentu.
  await page.addInitScript(s => localStorage.setItem('prague-life-save', JSON.stringify(s)), saved.legacy);
  await page.reload();
  await boot();
  const resumed = await read();
  assert.equal(resumed.m.step, saved.step);
  assert.equal(resumed.tourists, 4);
  assert.ok(resumed.m.clock >= saved.clock && resumed.m.clock <= saved.clock + 5);
  assert.equal(resumed.m.roughEvents, saved.roughEvents);
  assert.equal(resumed.money, start.money);
  assert.deepEqual(await page.evaluate(() => window.game.roads.courier.stats), saved.courier);
  assert.equal(await page.evaluate(() => window.game.maps.missionPoint?.x), hus.x);
  await walk(hus);
  await wait(() => window.game.guide.mission.progress > 0);
  assert.match((await read()).line, /pomník Jana Husa/i);
  await wait(() => window.game.guide.mission.step === 2);
  console.log('✓ zaostávání, save/reload za pochodu, druhý výklad');

  // Přístup od náměstí vede podloubím před Týnským chrámem.
  const third = await page.evaluate(() => window.game.maps.missionPoint);
  assert.deepEqual([third.x, third.z], [tyn.x, tyn.z]);
  assert.match(third.label, /vstup se schody/);
  await walk({ x: 47.2, z: -7.2 });
  await walk({ x: 51.7, z: -8.7 });
  await walk(tyn, false, true);
  await wait(() => window.game.guide.mission.progress > 0);
  assert.match((await read()).line, /Týnského chrámu/);
  await wait(() => window.game.guide.mission.state === 'done');
  const end = await read();
  assert.equal(end.tourists, 0);
  assert.ok(end.m.rating.stars >= 1 && end.m.rating.stars < 5);
  assert.equal(end.money - start.money, end.m.rating.pay + end.m.rating.tip);
  await frame(1);
  assert.equal((await read()).money, end.money);
  const jobs = await page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save')).jobs);
  assert.deepEqual(jobs.guide, { completed: 1, best: end.m.rating.stars });
  assert.deepEqual(jobs.stats.courier, saved.courier);
  assert.equal(await page.evaluate(() => window.game.maps.missionPoint), null);
  console.log('✓ třetí výklad, jednorázová výplata, odstranění skupiny a uložený výsledek');

  await page.evaluate(async ({ x, z }) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    (await import('/src/i18n/index.ts')).setLanguage('en');
  }, orloj);
  await press('KeyP');
  await click('guide');
  const englishPhone = await page.locator('#phone').innerText();
  assert.match(englishPhone, /Tours completed: 1/);
  assert.match(englishPhone, /Old Town Astronomical Clock and Town Hall/);
  assert.match(englishPhone, /Church of Our Lady before Týn/);
  await press('KeyP');
  await wait(() => !window.game.phone.open && document.getElementById('hud-prompt').textContent.includes('Start the tour'));
  await press('KeyF');
  await wait(() => window.game.guide.mission.progress > 0);
  assert.match((await read()).line, /Commentary/);
  await press('KeyP');
  await click('guide');
  await click('guide-cancel');
  const cancelled = await read();
  assert.equal(cancelled.m.failure, 'cancelled');
  assert.equal(cancelled.tourists, 0);
  assert.equal(cancelled.money, end.money);
  console.log('✓ angličtina a zrušení bez výplaty');
  assert.deepEqual(errors, [], 'Chyby v konzoli');
} finally { await browser.close(); }
