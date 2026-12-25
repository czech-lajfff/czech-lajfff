// Proti běžícímu produkčnímu vite preview, nikoli vývojovému Vite: výpadek JS modulu Rapieru (HTTP 503)
// musí vyvolat druhý požadavek na čerstvou adresu a fyzika se musí načíst.
// GAME_URL=http://127.0.0.1:4173/ PW_GL=mesa xvfb-run -a node tests/dev/deploy/physics-retry.mjs
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../../lib/browser.mjs';
import { fixClock } from '../../lib/fixed-scene.mjs';
import { startGame } from '../../lib/start-game.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://127.0.0.1:4173/');
url.searchParams.set('quality', 'low');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  const rapierRequests = [];
  const statuses = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/503/.test(m.text())) errors.push(m.text());
  });
  page.on('response', response => {
    if (/\/rapier[^/]*\.js$/.test(new URL(response.url()).pathname)) statuses.push(response.status());
  });
  let failed = false;
  await page.route(raw => /\/rapier[^/]*\.js$/.test(raw.pathname), async route => {
    rapierRequests.push(route.request().url());
    if (!failed) {
      failed = true;
      await route.fulfill({ status: 503, contentType: 'text/javascript', body: 'Service Unavailable' });
    } else await route.continue();
  });
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page, { buttonTimeout: 180_000, timeout: 60_000 * T });
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 30_000 });
  const state = await page.evaluate(() => ({
    ready: window.game.physics.ready, loadMs: window.game.physics.stats.loadMs,
  }));
  assert.equal(state.ready, true);
  assert.equal(rapierRequests.length, 2, `Počet požadavků na Rapier: ${JSON.stringify(rapierRequests)}`);
  const first = new URL(rapierRequests[0]), second = new URL(rapierRequests[1]);
  assert.equal(first.pathname, second.pathname);
  assert.equal(first.search, '');
  assert.ok(second.searchParams.has('retry'), `Druhý požadavek nemá čerstvou adresu: ${second.href}`);
  assert.deepEqual(statuses, [503, 200]);
  assert.deepEqual(errors, []);
  console.log(`✓ Rapier JS po HTTP 503: ${rapierRequests.length} požadavky, ${first.pathname} → ${second.pathname}${second.search}, fyzika připravena za ${Math.round(state.loadMs)} ms`);
} finally {
  await browser.close();
}
