// Ovládání hustoty, zelené vlny, veřejné dopravy a jejich uložení jen do božského slotu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('g32-god-traffic-seeded')) return;
    sessionStorage.setItem('g32-god-traffic-seeded', '1');
    localStorage.removeItem('prague-life-save');
    localStorage.removeItem('prague-life-god-save');
    localStorage.removeItem('prague-life-settings');
  });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('title', '0');
  url.searchParams.set('mode', 'god');
  url.searchParams.set('quality', 'low');
  url.searchParams.set('lang', 'cs');
  const shots = process.env.G32_SHOTS;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    const baseline = new URL(process.env.MAIN_URL);
    baseline.searchParams.set('title', '1');
    baseline.searchParams.set('quality', 'low');
    await page.goto(baseline.href);
    await checkRenderer(page);
    await startGame(page, { force: true });
    await clearWeather(page);
    await page.screenshot({ path: `${shots}/pred.jpg`, quality: 85 });
  }
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#god-panel-button');
  await page.evaluate(async () => { await window.game.roads.ready; });
  await clearWeather(page);
  await page.locator('#god-panel-button').click();
  await page.waitForSelector('#god-panel[open]');
  if (shots) await page.screenshot({ path: `${shots}/po.jpg`, quality: 85 });
  await page.evaluate(() => game.setSettings({ ...game.settings, language: 'en' }));
  assert.equal(await page.locator('#god-world-heading').textContent(), 'City traffic');
  assert.equal(await page.locator('#god-traffic-density').getAttribute('aria-label'), 'Road traffic density');
  await page.evaluate(() => game.setSettings({ ...game.settings, language: 'cs' }));
  assert.equal(await page.locator('#god-world-heading').textContent(), 'Provoz města');

  const cap = await page.locator('#god-density-limit').textContent();
  assert.match(cap, /100 %/);
  assert.match(cap, /18 aut/);
  assert.match(cap, /63 chodc/);
  const setRange = async (selector, value) => page.locator(selector).evaluate((el, n) => {
    el.value = String(n);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await setRange('#god-traffic-density', 0);
  await setRange('#god-pedestrian-density', 0);
  await page.locator('#god-green-wave').check();
  await page.locator('#god-transit-enabled').uncheck();
  assert.deepEqual(await page.evaluate(() => [
    game.god.trafficDensityPct, game.god.pedestrianDensityPct,
    game.roads.traffic.density, game.roads.traffic.greenWave,
    game.peds.density, game.peds.densityLimit,
    game.transitSys.enabled, game.roads.traffic.maxCars,
  ]), [0, 0, 0, true, 0, 63, false, 18]);

  // Vypnutí během jízdy: nevyhodí hráče za jízdy, automaticky jej vysadí na příští zastávce.
  await page.locator('#god-transit-enabled').check();
  await page.locator('#god-close').click();
  const queued = await page.evaluate(() => {
    const g = window.game, sys = g.transitSys;
    const car = sys.cars.find(c => c.kind === 'tram' && c.line.stopS.length > 1 && c.line.stopS[1] - c.line.stopS[0] > 20);
    if (!car) return null;
    car.s = car.line.stopS[0] + 5; car.next = 1; car.dwell = 0; car.stoppedAt = -1; car.speed = 2;
    sys.board(car);
    return true;
  });
  assert.ok(queued, 'v datech musí být použitelná tramvajová linka');
  await page.locator('#god-panel-button').click();
  await page.waitForSelector('#god-panel[open]');
  await page.locator('#god-transit-enabled').uncheck();
  const exitAt = await page.evaluate(() => ({
    riding: !!game.transitSys.riding,
    exitAt: game.transitSys.riding?.exitAt,
    next: game.transitSys.riding?.next,
    mode: game.player.mode,
  }));
  assert.deepEqual(exitAt, { riding: true, exitAt: 1, next: 1, mode: 'transit' });
  await page.locator('#god-close').click();
  await page.evaluate(() => {
    const car = game.transitSys.riding;
    car.s = car.line.stopS[car.exitAt] - 0.3;
    car.speed = 0; car.dwell = 0; car.stoppedAt = -1; car.next = car.exitAt;
  });
  await page.waitForFunction(() => window.game.transitSys.riding === null, null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => game.player.mode), 'foot');

  assert.ok(await page.evaluate(() => game.save(true)));
  const slots = await page.evaluate(() => ({
    god: JSON.parse(localStorage.getItem('prague-life-god-save')),
    real: localStorage.getItem('prague-life-save'),
  }));
  assert.equal(slots.god.mode, 'god');
  assert.equal(slots.god.godClock.trafficDensity, 0);
  assert.equal(slots.god.godClock.pedestrianDensity, 0);
  assert.equal(slots.god.godClock.greenWave, true);
  assert.equal(slots.god.godClock.transitEnabled, false);
  assert.equal(slots.real, null);
  await page.reload();
  await page.waitForSelector('#god-panel-button');
  await page.locator('#god-panel-button').click();
  await page.waitForSelector('#god-panel[open]');
  assert.deepEqual(await page.evaluate(() => [
    game.god.trafficDensityPct, game.god.pedestrianDensityPct,
    game.roads.traffic.greenWave, game.transitSys.enabled,
  ]), [0, 0, true, false]);

  // Návrat vytváří skutečnou relaci; její provozní volby zůstanou výchozí.
  await page.locator('#god-leave').click();
  await page.waitForFunction(() => document.querySelector('.title-kicker')?.textContent === 'Real life mode');
  await startGame(page, { force: true });
  await page.waitForFunction(() => window.game && !window.game.player.godMode);
  assert.deepEqual(await page.evaluate(() => [
    game.roads.traffic.density, game.roads.traffic.greenWave,
    game.transitSys.enabled, game.roads.traffic.maxCars,
  ]), [1, false, true, 18]);
  assert.deepEqual(errors, []);
  console.log('Hustota, zelená vlna, bezpečné vypnutí MHD a oddělený slot: OK');
} finally {
  await browser.close();
}
