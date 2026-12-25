// Taxi v aplikaci Práce na šířce 320 a 390 px a na počítači (#198): jedno plné tlačítko, ostatní kroky jako odkazy pod ním.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/taxi-phone.mjs [VÝSTUP]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/taxi-phone';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), errors = [];
try {
  for (const touch of [true, false]) {
    const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 720 }, hasTouch: touch, isMobile: touch, locale: 'cs-CZ' });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await fixClock(page, [2026, 12, 10, 10]); // čtvrtek 11 h, úřad má otevřeno
    await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
    if (touch) await checkRenderer(page);
    await startGame(page, { buttonTimeout: 240_000, input: touch ? 'touch' : 'keyboard' });
    await page.waitForFunction(() => window.game.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180_000 });
    await clearWeather(page);
    const run = (fn, a) => page.evaluate(fn, a);
    const open = async () => {
      await run(() => { window.game.togglePhone(false); window.game.togglePhone(true); });
      await page.locator('#phone [data-a="mission-work"]').first().click();
      await page.waitForTimeout(400);
    };
    /** plné tlačítko nad odkazy je nejvýš jedno, odkazy jsou dost vysoké a čitelné */
    const check = async (name) => {
      const found = await run(() => {
        const links = document.querySelector('#phone .phone-links'), rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number);
        const lum = c => { const [r, g, b] = rgb(c).map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const phone = lum(getComputedStyle(document.querySelector('#phone')).backgroundColor);
        const full = [...document.querySelectorAll('#phone [data-a="jobs:taxi"], #phone [data-a="jobs:taxiDuty"]')].filter(b => !b.closest('.phone-links'));
        const rows = [...links.querySelectorAll('button')].map(b => {
          const box = b.getBoundingClientRect(), ink = lum(getComputedStyle(b).color);
          return { text: b.textContent, height: box.height, wide: b.scrollWidth > b.clientWidth + 1, contrast: (Math.max(ink, phone) + 0.05) / (Math.min(ink, phone) + 0.05) };
        });
        return { full: full.map(b => b.textContent), rows };
      });
      console.log(name, JSON.stringify(found));
      assert.equal(found.full.length, 1, `${name}: jedno plné tlačítko`);
      for (const r of found.rows) assert.ok(r.height >= 44 && !r.wide && r.contrast >= 4.5, `${name}: ${JSON.stringify(r)}`);
    };
    const shots = async (name) => {
      for (const [width, height] of touch ? [[390, 844], [320, 568]] : [[1280, 720]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(500);
        await check(`${name} ${width}`);
        await page.locator('#phone .phone-links').last().evaluate(e => e.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${out}/taxi-${name}-${width}.jpg`, type: 'jpeg', quality: 88 });
      }
    };
    await run(() => { window.game.economy.money = 200_000; });
    await open(); await shots('bez-prukazu');
    await page.locator('#phone [data-a="jobs:taxiDuty"][data-v="permit"]').click();
    await page.waitForTimeout(300); await shots('zadost');
    await page.locator('#phone [data-a="jobs:taxiDuty"][data-v="pay"]').click();
    await run(() => { const g = window.game; g.ownCar.act('ownBuy', 'estate'); g.ownCar.act('ownConfirm'); });
    await open(); await shots('prukaz');
    if (!touch) {
      // obrys při výběru klávesnicí
      await page.locator('#phone .phone-links button').first().focus();
      await page.keyboard.press('Tab');
      const outline = await run(() => { const s = getComputedStyle(document.activeElement); return { text: document.activeElement.textContent, style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor }; });
      console.log('výběr klávesnicí', JSON.stringify(outline));
      assert.notEqual(outline.style, 'none');
      await page.screenshot({ path: `${out}/taxi-klavesnice-1280.jpg`, type: 'jpeg', quality: 88 });
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('✓ taxi v telefonu');
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
