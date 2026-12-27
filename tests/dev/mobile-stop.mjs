// Ověření dotykové pauzy, uložení a telefonu. Druhý argument „pred“ pořídí srovnávací snímky.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/mobile-stop', before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
try {
  for (const [device, w, h, deviceScaleFactor] of [['pixel', 360, 808, 3], ['legion', 800, 1280, 2]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor, locale: 'cs-CZ', hasTouch: true, isMobile: true });
    page.on('pageerror', e => errors.push(e.message));
    const url = gameUrl();
    url.searchParams.set('quality', 'low');
    await page.goto(url.href);
    await startGame(page, { input: 'touch', buttonTimeout: 300_000 * T });
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save'))?.savedAt);
    // Souřadnice místo locator.tap(), který by mohl tlačítko sám posunout do záběru.
    async function tap(selector) {
      const button = page.locator(selector);
      await button.waitFor({ state: 'visible' });
      const { x, y, width, height } = await button.boundingBox();
      const p = [x + width / 2, y + height / 2];
      assert(await button.evaluate((b, point) => b.contains(document.elementFromPoint(...point)), p), selector);
      await page.touchscreen.tap(...p);
    }
    for (const [side, width, height] of [['vyska', w, h], ['sirka', h, w]]) {
      const name = device + '-' + side;
      await page.setViewportSize({ width, height });
      const shot = step => page.screenshot({path: out + '/' + name + '-' + step + '.png'});
      const last = await saved();
      await tap('[data-touch=pause]');
      await tap('#pause [data-act=save]');
      await page.waitForFunction(old => JSON.parse(localStorage.getItem('prague-life-save'))?.savedAt > (old ?? ''), last);
      await tap('#pause [data-act=resume]');
      await tap('[data-touch=phone]');
      await page.locator('#phone .phone-dock').waitFor();
      await page.evaluate(() => {
        const list = document.querySelector('#phone .phone-body');
        list.scrollTop = list.scrollHeight;
      });
      await page.waitForTimeout(300);
      const gap = await page.evaluate(() => {
        const dock = document.querySelector('#phone .phone-dock');
        const edge = getComputedStyle(dock).position === 'sticky' ? dock.getBoundingClientRect().top : dock.parentElement.getBoundingClientRect().bottom;
        return edge - Math.max(...[...document.querySelectorAll('#phone .phone-groups .app')].map(b => b.getBoundingClientRect().bottom));
      });
      await shot('konec');
      if (!before) assert(gap >= 0, name + ' zakrytý řádek ' + gap);
      await page.evaluate(() => window.game.hud.notify('Zkouška oznámení při otevřeném telefonu', 'info', 15000));
      const note = page.locator('#hud-notify .notify').filter({ hasText: 'Zkouška oznámení' });
      await note.waitFor({ state: 'visible' });
      await page.waitForTimeout(400);
      await shot('hlaseni');
      if (!before && device === 'legion') {
        const a = await note.boundingBox(), b = await page.locator('#phone').boundingBox();
        assert(a.x + a.width <= b.x || a.y + a.height <= b.y, name + ' překryv oznámení');
      }
      await tap('[data-touch=close]');
    }
    // Při změně stání se nemění kontext. Ověřit i přepočet již zobrazených tlačítek.
    if (!before) assert.deepEqual(await page.evaluate(() => {
      const touch = window.game.touch;
      const visible = [false, true, false].map(canSkipStop => {
        touch.update({ ctx: 'transit', canSkipStop, canE: !canSkipStop, canF: false });
        return document.querySelector('[data-touch=skip]').checkVisibility();
      });
      window.game.syncTouch();
      return visible;
    }), [false, true, false]);
    // Události prohlížeče ověřit odděleně, bez čekání na pravidelný automatický zápis.
    for (const event of ['visibilitychange', 'pagehide']) {
      const last = await saved();
      await page.waitForTimeout(50);
      await page.evaluate(type => {
        if (type === 'pagehide') {
          window.dispatchEvent(new PageTransitionEvent(type));
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        } else {
          Object.defineProperty(document, 'hidden', { value: true, configurable: true });
          document.dispatchEvent(new Event(type));
          delete document.hidden;
          document.dispatchEvent(new Event(type));
        }
      }, event);
      assert.notEqual(await saved(), last, event);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('✓ Pauza, uložení, poslední řádek telefonu a hlášení');
} finally { await browser.close(); }
