// Počáteční a úplné panorama na sestavené verzi s profilem 20 Mb/s z cold-start.mjs.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, gameUrl, checkRenderer, T } from '../lib/browser.mjs';

const out = 'test-results/title-loading';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 40, downloadThroughput: 2_500_000, uploadThroughput: 625_000,
  });
  await page.addInitScript(() => {
    const marks = window.titleMarks = {};
    function sample() {
      const g = window.game;
      if (g && document.querySelector('#loading.title-ready')) {
        marks.menu ??= performance.now();
        if (g.buildings.lodVisible > 0) marks.first ??= performance.now();
        if (g.world.measurementStatus(-720, 0, 500).ready) {
          marks.ready = performance.now();
          marks.regions = g.buildings.lodRegions;
          return;
        }
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  await page.goto(gameUrl({ title: true }).href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.titleMarks.ready, null, { timeout: 240_000 * T });
  const marks = await page.evaluate(() => window.titleMarks);
  console.log({ ...marks, firstMs: marks.first - marks.menu, readyMs: marks.ready - marks.menu });
  await page.screenshot({ path: out + '/panorama.png' });
  await page.locator('[aria-controls="title-more-actions"]').click();
  await page.click('#title-privacy');
  await page.screenshot({ path: out + '/privacy.png' });
  assert.ok(marks.first, 'Po dočtení nejsou vidět bloky domů');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
