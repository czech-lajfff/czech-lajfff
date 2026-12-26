// Proti produkčnímu sestavení přes vite preview, prázdná mezipaměť, MB odpovědí včetně hlaviček.
// GAME_URL=http://localhost:4173/ node tests/dev/android-data.mjs [medium|high|snimky] [výstup]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock, clearWeather, checkQuality } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const mode = process.argv[2] ?? 'medium', out = process.argv[3] ?? 'test-results/android-data';
assert.ok(['medium', 'high', 'snimky'].includes(mode));
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 808, height: 360 }, hasTouch: true, isMobile: true, locale: 'cs-CZ',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36' });
  const errors = [], transfers = [];
  page.on('pageerror', e => errors.push(e.message));
  const url = gameUrl();
  url.searchParams.set('quality', mode === 'snimky' ? 'low' : mode);
  url.searchParams.set('weather', 'climate');
  await fixClock(page);
  if (mode === 'snimky') {
    mkdirSync(out, { recursive: true });
    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', {
      value: Object.assign(new EventTarget(), { type: 'wifi', effectiveType: '3g', saveData: true }),
    }));
  }
  // Zachytí i workery. Fázi určuje okamžik dokončení odpovědi.
  page.context().on('requestfinished', request => {
    if (new URL(request.url()).origin !== url.origin) return;
    transfers.push(request.sizes().then(s => s.responseBodySize + s.responseHeadersSize, () => null));
  });
  page.context().on('requestfailed', r => { if (r.url().startsWith(url.origin)) errors.push(r.failure()?.errorText); });
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  await checkQuality(page, mode === 'snimky' ? 'low' : mode);
  if (mode === 'snimky') {
    assert.match(await page.locator('#browser-support').innerText(), /rané alfě/);
    for (const [name, width, height, deviceScaleFactor] of [['pixel', 360, 808, 3], ['legion', 800, 1280, 2]]) {
      const session = await page.context().newCDPSession(page);
      for (const [dir, w, h] of [['vyska', width, height], ['sirka', height, width]]) {
        await session.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor, mobile: true });
        for (const type of ['wifi', 'cellular']) {
          await page.evaluate(type => {
            navigator.connection.type = type;
            navigator.connection.dispatchEvent(new Event('change'));
          }, type);
          assert.equal(await page.locator('[data-i18n="ui.compat.cellular"]').isVisible(), type === 'cellular');
          if (name === 'pixel' && dir === 'vyska') {
            const gap = await page.evaluate(() => {
              const bounds = id => document.getElementById(id).getBoundingClientRect();
              return bounds('look-btn').top - Math.max(bounds('start-btn').bottom, bounds('settings-btn').bottom);
            });
            assert.ok(gap >= 12, `Mezera před druhým řádkem tlačítek je jen ${gap} px`);
          }
          // Playwright při vlastním snímání obnoví původní rozměry stránky.
          const { data } = await session.send('Page.captureScreenshot', { format: 'png' });
          const png = Buffer.from(data, 'base64');
          assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [w * deviceScaleFactor, h * deviceScaleFactor]);
          writeFileSync(`${out}/${type}-${name}-${dir}.png`, png);
        }
      }
      await session.detach();
    }
  } else {
    await startGame(page, { input: 'touch' });
    await clearWeather(page);
    const start = transfers.length;
    const walk = await page.evaluate(async () => {
      const g = window.game, t0 = performance.now(), sim = g.simTime;
      const pos = g.player.pos;
      let x = pos.x, z = pos.z, distance = 0, turns = 0;
      g.input.setVirtual('KeyW', 1);
      while (performance.now() - t0 < 600_000) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (g.crashed || g.paused || !g.started) throw Error('Přerušená chůze');
        const step = Math.hypot(pos.x - x, pos.z - z);
        distance += step;
        if (step < 0.3) { g.rig.yaw += 1.2; turns++; }
        x = pos.x; z = pos.z;
      }
      g.input.setVirtual('KeyW', 0);
      return { distance, turns, seconds: (performance.now() - t0) / 1000, simulatedSeconds: g.simTime - sim };
    });
    const sizes = await Promise.all(transfers);
    assert.ok(sizes.every(n => n !== null && n >= 0), 'velikosti všech odpovědí');
    const sum = list => list.reduce((a, b) => a + b, 0);
    console.log(JSON.stringify({ mode, ...walk, startBytes: sum(sizes.slice(0, start)), walkBytes: sum(sizes.slice(start)), requests: sizes.length }));
    assert.ok(walk.distance > 100, 'postava během měření skutečně šla');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
