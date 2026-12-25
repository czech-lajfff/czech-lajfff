// Posouváme pouze skutečné hodiny testu; produkční tempo a hodnoty jsou stejné jako při hraní.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + Number(sessionStorage.skew || 0);
  });
  const boot = async () => {
    await startGame(page, { buttonTimeout: 240000 });
    await page.waitForFunction(() => window.game.started);
    await page.evaluate(() => {
      const g = window.game;
      g.time.setDate(2026, 6, 15); g.time.seconds = 13*3600;
      g.city.weather.force('clear', 999, true);
    });
  };
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await boot();
  const shot = async name => {
    mkdirSync('test-results/energy', { recursive: true });
    await page.screenshot({ path: 'test-results/energy/' + name + '.jpg', clip: { x: 744, y: 0, width: 256, height: 96 } });
  };
  if (process.env.ENERGY_MAIN_SHOT) {
    await shot('main');
  } else {
    await page.evaluate(() => { sessionStorage.skew = 13 * 3600000; });
    await page.waitForFunction(() => document.querySelector('#hud-energy').value === 19);
    // viditelnost údajů se přepočítává čtyřikrát za sekundu
    await page.getByRole('meter', { name: 'Energie' }).waitFor({ timeout: 10_000 });
    assert.match(await page.locator('#hud-notify').innerText(), /Sprint je pomalejší/);
    await shot('v4');
    const before = await page.evaluate(() => {
      const g = window.game;
      g.player.godMode = true;
      const level = g.energy.level;
      sessionStorage.skew = 14 * 3600000; g.tickEnergy();
      return [level, g.energy.level];
    });
    assert.equal(before[0], before[1]);
    // Nákup musí proběhnout v otevřené scéně obchodu, jinak jej ochrana interiéru odmítne.
    await page.evaluate(() => { const g = window.game; g.interiors.enter('shop', '', g.player.pos.x, g.player.pos.z, 1); });
    await page.waitForFunction(() => window.game.interiors.current?.type === 'shop' && !window.game.fading, null, { timeout: 120000 });
    const changes = await page.evaluate(() => {
      const g = window.game;
      g.player.godMode = false;
      const counter = g.interiors.spots.at(-1);
      const buy = i => { counter.action(); g.hud.dialogKey('Digit' + i); };
      const a = g.energy.level; buy(1); const b = g.energy.level; buy(2);
      const c = g.energy.level;
      // Platný klíč je předpokladem hotelového spánku; samotný příjem ověřuje lodging.mjs.
      g.lodging.load({ id: 1, paid: true, day: g.time.day, nights: 7 });
      const date = new Date(g.time.day * 86400000);
      g.time.setDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
      g.interiors.build('hotel', '', 1).spots.find(s => s.label() === 'Jít spát').action();
      return [b-a, c-b, g.constructor.loadSave().energy.rest];
    });
    assert.deepEqual(changes, [5, 1, 'sleep']);
    // Dvě skutečné hodiny v uloženém hotelu; při dalším startu je postava vzhůru.
    const sleepLevel = await page.evaluate(() => window.game.constructor.loadSave().energy.level);
    const saved = Date.now();
    await page.reload();
    await page.evaluate(() => { sessionStorage.skew = 16 * 3600000; });
    await boot();
    const woke = await page.evaluate(() => ({ level: window.game.energy.level, hud: document.querySelector('#hud-energy').value }));
    // 12,5 bodu za hodinu; na pomalém stroji se do spánku počítá i skutečná doba načítání
    const slept = woke.level - sleepLevel, loading = (Date.now() - saved) / 3600000 * 12.5;
    assert.ok(slept > 24.9 && slept < 25.1 + loading, JSON.stringify({ sleepLevel, woke, loading }));
    await page.waitForFunction(expected => document.querySelector('#hud-energy').value === expected, Math.round(woke.level));
    assert.equal(await page.evaluate(() => { window.game.save(); return window.game.constructor.loadSave().energy.rest; }), 'awake');
    // Tentokrát byla hra uložená mimo postel: ani po deseti hodinách není energie plná.
    await page.reload();
    await page.evaluate(() => { sessionStorage.skew = 26 * 3600000; });
    await boot();
    await page.waitForFunction(() => document.querySelector('#hud-energy').value === 75);
  }
  assert.deepEqual(errors, []);
  console.log('Energie: kontrola prošla, bez chyb v konzoli.');
} finally { await browser.close(); }
