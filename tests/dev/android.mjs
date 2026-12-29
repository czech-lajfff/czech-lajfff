// Dev server. Rozložení a skutečné načtení voleb nad modelovými údaji, bez měření rychlosti.
// GAME_URL=http://localhost:5173/ node tests/dev/android.mjs [výstup] [pred]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, gameUrl, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/android', before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
try {
  for (const [name, width, height, dpr, gpu, quality, limit] of [
    ['pixel', 360, 808, 3, 'Mali-G715', 'medium', 30],
    ['legion', 800, 1280, 2, 'Adreno (TM) 750', 'high', 60],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: true,
      isMobile: true, locale: 'cs-CZ', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36' });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page);
    // Předáváme jen údaje detektoru. WebGL a kontrola skutečného vykreslovače zůstávají beze změny.
    await page.route(/\/src\/settings\/device\.ts(?:\?.*)?$/, async route => {
      const response = await route.fetch();
      const code = (await response.text()).replace('function deviceInfo(', 'function actualDeviceInfo(');
      await route.fulfill({ response, body: code + '\nexport function deviceInfo(gl) { return { ...actualDeviceInfo(gl), cores: 8, memory: 8, gpu: ' + JSON.stringify(gpu) + ' }; }\n' });
    });
    await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { value: false }));
    const url = gameUrl();
    url.searchParams.set('weather', 'climate');
    if (before) url.searchParams.set('quality', quality);
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
    await checkRenderer(page);
    const settings = await page.evaluate(() => window.game.settings);
    assert.equal(settings.quality, quality);
    if (!before) {
      assert.equal(settings.fpsLimit, limit);
      assert.equal(settings.autoResolution, true);
    }
    await startGame(page, { input: 'touch' });
    await clearWeather(page);
    for (const [orientation, w, h] of [['vyska', width, height], ['sirka', height, width]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h && !!window.game.touch, [w, h]);
      await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
      await page.screenshot({ path: `${out}/${name}-${orientation}.png` });
      for (const id of ['map', 'pause']) {
        const button = page.locator(`[data-touch="${id}"]`);
        assert.ok(await button.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
            && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }), `${name} ${orientation} ${id}`);
      }
    }
    await page.evaluate(() => window.game.settingsMenu.show(undefined, true));
    await page.locator('#set-fps-limit').selectOption('0');
    await page.locator('[data-quality="low"]').tap();
    url.searchParams.delete('quality');
    if (before) await page.goto(url.href); else await page.reload();
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
    assert.deepEqual(await page.evaluate(() => [window.game.settings.quality, window.game.settings.fpsLimit]), ['low', 0]);
    await page.close();
    console.log(name, '✓ obě orientace a uložená volba');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
