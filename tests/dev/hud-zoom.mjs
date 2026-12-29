// GAME_URL=http://localhost:5174/ node tests/dev/hud-zoom.mjs [složka snímků]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/hud-zoom';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ locale: 'cs-CZ', isMobile: true, hasTouch: true, viewport: { width: 320, height: 640 } });
  await fixClock(page, [2026, 6, 15, 12]);
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await startGame(page, { input: 'touch', buttonTimeout: 240_000 * T });
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game;
    g.trip.load({ done: ['orloj', 'ticket'] });
    g.onboarding.state = { v: 1, skipped: false, done: ['controls', 'photo', 'phone', 'trip', 'ticket'] };
    g.onboarding.render();
    g.trip.act('trip-nav');
    document.documentElement.style.fontSize = '200%';
  });
  await page.locator('#nav-panel:not(.hidden) b').first().waitFor();
  const errors = [];
  for (const [width, height, language] of [[320, 640, 'cs'], [390, 844, 'en'], [844, 390, 'en'], [640, 320, 'cs']]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(async language => {
      const g = window.game;
      g.setSettings({ ...g.settings, language });
      await g.waitSim(0.5);
    }, language);
    await page.screenshot({ path: `${out}/nav-${width}.png` });
    const issues = await hudOverlaps(page, { stick: true });
    for (const selector of ['#first-start[data-step=bridge]', '#nav-panel', '#nav-panel b', '#hud-clock']) {
      const el = page.locator(selector).first();
      if (!await el.isVisible()) issues.push(`${selector} není vidět`);
      else if (await el.evaluate(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)) issues.push(`${selector} přetéká`);
    }
    console.log(width, language, issues);
    errors.push(...issues);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
