// Pořiď stejné snímky proti výchozí (pred) a upravené verzi.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/mobile-prompts';
const before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();

try {
  const devices = [
    { device: 'pixel', width: 360, height: 808, deviceScaleFactor: 3, languages: ['cs', 'en'] },
    { device: 'legion', width: 800, height: 1280, deviceScaleFactor: 2, languages: ['cs'] },
  ];
  for (const { device, width, height, deviceScaleFactor, languages } of devices) {
    for (const lang of languages) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, hasTouch: true, isMobile: true });
      try {
        await fixClock(page, [2026, 6, 15, 13]);
        const url = gameUrl();
        url.searchParams.set('quality', 'low');
        url.searchParams.set('lang', lang);
        await page.goto(url.href);
        await startGame(page, { input: 'touch', buttonTimeout: 300_000 * T });
        const clock = page.locator('#hud-now');
        const map = page.locator('#minimap');
        const dialog = page.locator('#dialog');
        const phone = page.locator('#phone');

        await clock.waitFor();
        await page.evaluate(() => {
          const g = window.game;
          const station = g.transit.metroStations.find(s => s.name === 'Můstek');
          g.metro.openMenu(station);
        });
        await dialog.locator('.metro-picker').waitFor();
        await page.waitForTimeout(300);
        await page.screenshot({ path: out + '/' + device + '-' + lang + '-vyska-dialog.png' });
        const hint = dialog.locator('b').filter({ hasText: /platnou jízdenku|a valid ticket/i }).first();
        await hint.waitFor();
        const text = await hint.evaluate(el => el.parentElement.textContent);
        assert.match(text, lang === 'cs' ? /Jízdenky/ : /Tickets/);
        assert.equal(/\bP\b/.test(text), before, text);
        assert.equal(await clock.isVisible(), before || device === 'legion', 'hodiny při otevřeném dialogu');
        assert.equal(await dialog.locator('.opt-key').first().isVisible(), before, 'číselné zkratky');
        await page.tap('[data-touch=close]');
        await dialog.waitFor({ state: 'hidden' });
        await clock.waitFor();

        await page.setViewportSize({ width: height, height: width });
        await map.waitFor();
        await page.tap('[data-touch=phone]');
        await phone.waitFor();
        await page.waitForTimeout(300);
        await page.screenshot({ path: out + '/' + device + '-' + lang + '-sirka-telefon.png' });
        assert.equal(await map.isVisible(), before || device === 'legion', 'minimapa při otevřeném telefonu');
        await page.tap('[data-touch=close]');
        await phone.waitFor({ state: 'hidden' });
        await map.waitFor();
      } finally { await page.close(); }
    }
  }
  console.log('Hodiny, text jízdenky, číselné zkratky a minimapa ověřeny v obou jazycích.');
} finally { await browser.close(); }
