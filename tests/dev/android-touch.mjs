// Ovládání v Chromiu, nikoli odhad rychlosti na zařízení. Poslední argument „pred“ pro snímky původní pauzy.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/android-touch', before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
try {
  for (const [name, width, height, dpr] of [['pixel', 360, 808, 3], ['legion', 800, 1280, 2]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr, locale: 'cs-CZ', hasTouch: true, isMobile: true });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page);
    const url = gameUrl();
    url.searchParams.set('quality', 'low');
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
    await checkRenderer(page);
    await startGame(page, { input: 'touch' });
    await clearWeather(page);
    await page.waitForFunction(() => document.getElementById('first-start')?.textContent.includes('páčkou'));
    await page.locator('[data-touch="pause"]').tap();
    await page.waitForSelector('#pause:not(.hidden)');
    for (const [orientation, w, h] of [['vyska', width, height], ['sirka', height, width]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [w, h]);
      await page.screenshot({ path: `${out}/${name}-${orientation}.png` });
    }
    const panel = page.locator('#pause .pause-panel');
    if (!before) {
      assert.equal(await panel.locator('[data-act="photo"]').innerText(), 'Fotorežim');
      const layout = await panel.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        const title = el.querySelector('[data-act="title"]').getBoundingClientRect();
        const resume = el.querySelector('[data-act="resume"]');
        const style = getComputedStyle(resume);
        const outline = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        return {
          visible: el.scrollTop === 0 && title.top >= bounds.top && title.bottom <= bounds.bottom,
          gap: resume.getBoundingClientRect().top - outline - el.querySelector('h2').getBoundingClientRect().bottom,
          hint: el.querySelector('.menu-hint:last-child').getBoundingClientRect().bottom <= bounds.bottom,
        };
      });
      assert.ok(layout.visible, 'Hlavní nabídka je vidět bez posunu na šířku');
      assert.ok(layout.gap >= 4, 'mezi nadpisem a rámečkem Pokračovat zbývají alespoň 4 px');
      assert.ok(layout.hint, 'celá nápověda je vidět bez posunu na šířku');
    }
    await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
    await panel.locator('[data-act="privacy"]').tap();
    await page.locator('dialog.privacy[open] header button').tap();
    await page.waitForSelector('dialog.privacy', { state: 'detached' });
    if (!before) {
      const button = page.locator('#pause [data-act="fullscreen"]');
      await button.tap();
      await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
      await button.tap();
      await page.waitForFunction(() => !document.fullscreenElement);
      await page.locator('#pause [data-act="settings"]').tap();
      await page.locator('#set-graphics-more').tap();
      const search = page.locator('#set-parts-find');
      await search.tap();
      await page.setViewportSize({ width: height, height: 230 });
      await search.fill('stíny');
      assert.equal(await search.inputValue(), 'stíny');
      await page.setViewportSize({ width: height, height: width });
      await page.locator('#settings [data-act="close"]').tap();
      await page.locator('#pause [data-act="resume"]').tap();
      await page.waitForSelector('[data-touch="pause"]');
      if (name === 'pixel') {
        // Prohlížeč bez API celé obrazovky. Nevyžaduje rozpoznávání modelu podle názvu.
        await page.evaluate(() => { Object.defineProperty(document.documentElement, 'requestFullscreen', { value: undefined }); });
        await page.locator('[data-touch="pause"]').tap();
        await panel.waitFor();
        assert.equal(await button.count(), 0);
        await panel.locator('[data-act="resume"]').tap();
      }
      if (name === 'legion') {
        await page.evaluate(() => {
          const pad = window.testPad = { index: 0, mapping: 'standard', axes: [0, -1, 0, 0], buttons: [], connected: true };
          Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
          Object.defineProperty(document, 'hasFocus', { value: () => true });
          window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
        });
        await page.waitForFunction(() => window.game.input.isDown('KeyW'));
        await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: window.testPad })));
        assert.equal(await page.evaluate(() => window.game.input.isDown('KeyW')), false);
      }
    }
    await page.close();
    console.log(name, '✓');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
