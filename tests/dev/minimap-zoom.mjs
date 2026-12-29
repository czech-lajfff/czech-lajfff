// #1761: stejný výchozí záběr pro srovnání, výzva a trasa vedle tabulky.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/minimap-zoom';
mkdirSync(out, { recursive: true });
const before = process.argv.includes('--before');
const browser = await launchBrowser();
const errors = [];
try {
  for (const touch of [false, true]) {
    if (!touch && process.argv.includes('--touch-only')) continue;
    const page = await browser.newPage({ locale: 'cs-CZ', hasTouch: touch, isMobile: touch, viewport: { width: touch ? 390 : 1280, height: touch ? 844 : 720 } });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page, [2026, 6, 15, 12]);
    await page.goto(new URL('?quality=low' + (touch ? '&touch=1' : ''), process.env.GAME_URL ?? 'http://localhost:5174/').href);
    await startGame(page, { buttonTimeout: 240000, input: touch ? 'touch' : 'keyboard' });
    await checkRenderer(page);
    if (!before) {
      // Skutečný chodník bez vlastního jména. Počkej i po uplynutí dřívějších pěti sekund.
      await page.evaluate(() => window.game.player.spawn(258.2, -314.65));
      await page.waitForFunction(() => document.getElementById('hud-place').textContent === 'Dlouhá');
      await page.waitForTimeout(5300);
      assert.equal(await page.locator('#hud-place').innerText(), 'Dlouhá');
      assert.ok(await page.locator('#hud-place').isVisible());
    }
    await page.evaluate(async () => {
      const g = window.game, { t } = await import('/src/i18n/index.ts');
      g.player.spawn(0, 0);
      g.rig.yaw = .7;
      g.maps.waypoint = { x: 900, z: 0, label: 'Praha' };
      g.roads.nav.plan('mode');
      g.resolveInteractions = function () {
        this.offers = [{ key: 'KeyE', label: t('talk.label'), dist: 1, action() {} }];
        Object.getPrototypeOf(g).resolveInteractions.call(this);
      };
      g.hud.setPlace('Staroměstské náměstí');
      g.hud.setPlace = () => {};
    });
    const level = () => page.evaluate(() => window.game.settings.miniZoom);
    if (!before && !touch) {
      for (const [key, expected] of [['Equal', 1], ['NumpadSubtract', 0], ['Minus', -1], ['NumpadAdd', 0]]) {
        await page.keyboard.press(key);
        await page.waitForFunction(n => window.game.settings.miniZoom === n, expected);
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-settings')).miniZoom), expected);
      }
    }
    for (const [width, height] of touch ? [[390, 844], [844, 390], [320, 640]] : [[1280, 720]]) {
      await page.setViewportSize({ width, height });
      for (const largeText of [false, true]) for (const language of ['cs', 'en']) {
        await page.evaluate(({ largeText, language }) => { const g = window.game; g.setSettings({ ...g.settings, largeText, language }); }, { largeText, language });
        await page.waitForTimeout(1700);
        const id = language + '-' + width + (largeText ? '-velke' : '');
        const clashes = await hudOverlaps(page, { stick: touch });
        console.log(id, clashes);
        await page.screenshot({ path: `${out}/${id}.jpg`, quality: 90 });
        if (before) continue;
        if (!await page.locator('#hud-place').isVisible() || clashes.some(c => /mini-frame|hud-place|minimap/.test(c))) errors.push(id);
        if (touch) {
          const sign = page.locator('#hud-place');
          assert.equal(await sign.getAttribute('aria-label'), 'Staroměstské náměstí');
          assert.equal(await sign.innerText(), 'Staroměstské nám.');
          assert.ok(await sign.evaluate(el => el.scrollWidth <= el.clientWidth), 'Zkratka názvu se nevejde');
          const b = await sign.boundingBox(), map = await page.locator('#minimap').boundingBox();
          assert.ok(b.y >= map.y + .8 * map.height, 'Tabulka zabírá přes pětinu minimapy');
          const button = page.locator('#mini-zoom');
          assert.ok((await button.boundingBox()).width >= 44);
          for (const n of [1, -1, 0]) {
            await button.tap({ timeout: 5000 });
            assert.equal(await level(), n);
            if (n) await page.waitForFunction(() => Number.isFinite(window.game.maps.miniAt));
            if (n) await page.screenshot({ path: `${out}/${id}-${n === 1 ? 'detail' : 'okoli'}.jpg`, quality: 90 });
          }
        } else {
          for (const [key, n] of [['Equal', 1], ['Minus', 0], ['Minus', -1], ['Equal', 0]]) {
            await page.keyboard.press(key);
            await page.waitForFunction(n => window.game.settings.miniZoom === n, n);
            if (n) await page.waitForFunction(() => Number.isFinite(window.game.maps.miniAt));
            if (n) await page.screenshot({ path: `${out}/${id}-${n === 1 ? 'detail' : 'okoli'}.jpg`, quality: 90 });
          }
        }
      }
    }
    await page.close();
  }
} finally { await browser.close(); }
assert.deepEqual(errors, []);
