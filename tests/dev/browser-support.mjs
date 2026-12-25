// #1224: předběžná kontrola prohlížeče a nabídka kvality v běžící hře.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results/browser-support';
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('title', '0');
const timeout = 30_000 * T;
await mkdir(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
try {
  for (const kind of ['no-webgl2', 'mobile', 'software', 'keep', 'lower']) {
    const touch = kind === 'mobile' || kind === 'lower';
    const locale = kind === 'no-webgl2' || kind === 'keep' ? 'cs-CZ' : 'en-GB';
    const context = await browser.newContext({
      hasTouch: touch, locale, viewport: { width: 320, height: 640 },
      ...(kind === 'mobile' ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36' } : {}),
    });
    try {
      const page = await context.newPage();
      const downloads = [];
      // Vývojový server podává z /src/data/ i zdrojové moduly, ty nejsou daty světa.
      page.on('request', request => {
        const { pathname } = new URL(request.url());
        if (pathname.includes('/data/') && !pathname.includes('/src/')) downloads.push(request.url());
      });
      await fixClock(page);
      await page.addInitScript(test => {
        if (test === 'no-webgl2') {
          const getContext = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
            return type === 'webgl2' ? null : getContext.call(this, type, ...rest);
          };
        } else if (test === 'keep' || test === 'lower') {
          Object.defineProperty(navigator, 'webdriver', { get: () => false });
          // Změní jen identifikaci vykreslovače, samotné WebGL kreslí dál přes Mesu.
          const parameter = WebGL2RenderingContext.prototype.getParameter;
          WebGL2RenderingContext.prototype.getParameter = function(p) {
            return p === this.RENDERER || p === 0x9246 ? 'ANGLE (test hardware)' : parameter.call(this, p);
          };
        }
      }, kind);

      const gameUrl = new URL(url);
      if (touch) gameUrl.searchParams.set('touch', '1');
      gameUrl.searchParams.set('weather', 'climate');
      await page.goto(gameUrl.href);
      const support = page.locator('#browser-support');
      const offer = page.locator('#perf-prompt');
      if (kind === 'no-webgl2') {
        await expect(support).toHaveAttribute('data-state', 'unsupported', { timeout });
        await expect(support).toContainText('WebGL 2 není k dispozici');
        await expect(page.locator('#start-btn')).toBeHidden();
        assert.deepEqual(downloads, [], 'blokovaný start nesmí načítat svět');
        await page.screenshot({ path: join(out, `${kind}.png`) });
      } else {
        const start = page.locator('#start-btn');
        await expect(start).toBeVisible({ timeout: 240_000 });
        if (kind === 'software' || kind === 'mobile') {
          await expect(support).toHaveAttribute('data-state', 'limited');
          await expect(support).toContainText(kind === 'mobile' ? 'Limited support on mobile devices' : 'The CPU is rendering the graphics');
          await page.screenshot({ path: join(out, `${kind}.png`) });
        } else {
          await expect(support).toBeHidden();
        }
        await startGame(page, { input: touch ? 'touch' : 'keyboard', timeout });
        if (kind === 'mobile') assert.ok(downloads.length > 0, 'mobil stáhne svět a spustí hru');
        await page.evaluate(() => {
          const g = window.game;
          g.setSettings({ ...g.settings, quality: 'medium' });
        });
        // Skutečný Game.frame s kontrolovanými rAF intervaly. V tomto úseku se
        // nekreslí do GPU, aby byl posun několika set snímků na Mese rychlý.
        const slowFrames = () => page.evaluate(() => {
          const g = window.game;
          const render = g.renderer.render;
          g.renderer.render = () => {};
          try { for (let i = 0; i < 570; i++) g.stepFrame(49); }
          finally { g.renderer.render = render; g.stepFrame(); }
        });
        await slowFrames();
        assert.equal(await page.evaluate(() => window.game.settings.quality), 'medium', 'samotná nabídka nemění kvalitu');
        if (kind === 'software' || kind === 'mobile') {
          await expect(offer).toBeHidden();
        } else {
          await expect(offer).toBeVisible({ timeout });
          const lower = offer.locator('[data-perf="lower"]');
          const keep = offer.locator('[data-perf="keep"]');
          const bounds = await offer.boundingBox();
          assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320);
          await page.screenshot({ path: join(out, `${kind}.png`) });
          if (kind === 'keep') {
            await page.keyboard.press('Tab');
            await expect(lower).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(offer.locator('[data-perf="benchmark"]')).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(keep).toBeFocused();
            await page.keyboard.press('Enter');
          } else {
            await lower.tap();
          }
          await expect(offer).toBeHidden();
          assert.equal(await page.evaluate(() => window.game.settings.quality), kind === 'lower' ? 'low' : 'medium');
          await slowFrames();
          await expect(offer).toBeHidden();
        }
      }
      console.log(`✓ ${kind}`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
