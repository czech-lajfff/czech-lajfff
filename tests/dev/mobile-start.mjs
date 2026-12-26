// Produkční sestavení přes GAME_URL=http://localhost:4173/ node tests/dev/mobile-start.mjs [výstup]
// Po celou dobu startu 1 Mbit/s, zvlášť zachytitelná chyba paměti bez vyčerpání paměti stroje.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkQuality, checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/mobile-start';
mkdirSync(out, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'medium');
url.searchParams.set('weather', 'climate');
const browser = await launchBrowser({ longRun: true });
try {
  for (const mode of ['memory', 'slow']) {
    const page = await browser.newPage({ viewport: { width: 360, height: 808 }, deviceScaleFactor: 3,
      hasTouch: true, isMobile: true, locale: 'cs-CZ',
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/142.0.0.0 Mobile Safari/537.36' });
    const transfers = [], errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.context().on('requestfinished', r => {
      if (new URL(r.url()).origin === url.origin) transfers.push(r.sizes().then(s => s.responseHeadersSize + s.responseBodySize, () => null));
    });
    if (mode === 'memory') {
      await page.addInitScript(() => {
        const original = window.fetch;
        window.fetch = async (...args) => {
          if (String(args[0]).endsWith('/world/index.json')) throw new RangeError('Array buffer allocation failed');
          return original(...args);
        };
      });
    } else {
      const session = await page.context().newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.emulateNetworkConditions', {
        offline: false, latency: 100, downloadThroughput: 125_000, uploadThroughput: 62_500,
      });
    }
    await page.addInitScript(() => {
      window.steps = [];
      const observer = new MutationObserver(() => {
        const width = document.querySelector('#loading-fill')?.style.width;
        if (!width || window.steps.at(-1)?.width === width) return;
        window.steps.push({ ms: Math.round(performance.now()), width, text: document.querySelector('#loading-text')?.textContent });
      });
      observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
    });
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180_000 * T });
    if (mode === 'slow') {
      await page.waitForFunction(() => document.querySelector('#loading-text')?.textContent.includes('Staženo'), null, { timeout: 120_000 * T });
      await page.screenshot({ path: `${out}/download.png` });
    }
    await page.waitForSelector('#start-btn:not(.hidden), #retry-btn:not(.hidden)', { timeout: 360_000 * T });
    const sizes = await Promise.all(transfers);
    const steps = await page.evaluate(() => window.steps);
    console.log(JSON.stringify({ mode, steps: steps.slice(0, 5), last: steps.at(-1), requests: sizes.length,
      bytes: sizes.includes(null) ? null : sizes.reduce((a, b) => a + b, 0) }));
    await page.screenshot({ path: `${out}/${mode}.png` });
    assert.deepEqual(errors, []);
    if (mode === 'memory') {
      assert.ok(await page.locator('#retry-btn').isVisible());
      const alert = await page.locator('#loading-text[role=alert]').innerText();
      console.log('Hláška při nedostatku paměti', alert);
      assert.match(alert, /dost volné paměti/i);
    } else {
      assert.ok(!sizes.includes(null));
      assert.ok(await page.locator('#start-btn').isVisible());
      assert.ok(steps.some(s => parseFloat(s.width) > 2 && parseFloat(s.width) < 10));
      assert.equal(steps.at(-1).width, '100%');
      await checkRenderer(page);
      await checkQuality(page, 'medium');
    }
    await page.close();
  }
} finally { await browser.close(); }
