// Po tools/cloudflare-release.mjs spusťte statický server nad jeho výstupem bez SPA fallbacku.
// GAME_URL=http://127.0.0.1:4176/ PW_GL=mesa node tests/dev/release-paths.mjs cesta-k-vystupu
import assert from 'node:assert/strict';
import { list } from '../../tools/cloudflare-release.mjs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const url = new URL(process.env.GAME_URL);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
const files = new Set(list(process.argv[2]));
const browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const pending = new Map(), missing = new Set(), errors = [], shops = [];
  let count = 0;
  context.on('request', request => {
    const target = new URL(request.url());
    if (target.origin !== url.origin) return;
    const path = decodeURIComponent(target.pathname.slice(1)) || 'index.html';
    count++;
    pending.set(request, path);
    if (!files.has(path)) missing.add(path);
  });
  context.on('response', response => {
    const path = pending.get(response.request());
    if (!path) return;
    if (response.status() >= 400) errors.push([path, response.status()]);
    if (path.endsWith('/ultra/shops.json')) shops.push(path);
  });
  context.on('requestfinished', request => pending.delete(request));
  context.on('requestfailed', request => {
    if (pending.has(request)) errors.push([pending.get(request), request.failure()?.errorText]);
    pending.delete(request);
  });
  url.searchParams.set('quality', 'ultra');
  url.searchParams.set('title', '1');
  page.setDefaultTimeout(240_000);
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await startGame(page, { ready: false, timeout: 240_000 });
  await page.waitForFunction(() => window.game?.started && window.game.canTravel && window.game.simTime > 0);
  await page.waitForTimeout(3000);
  const deadline = Date.now() + 30_000;
  while (pending.size && Date.now() < deadline) await page.waitForTimeout(100);
  console.log({ count, shops, missing: [...missing], errors, pending: [...pending.values()] });
  assert.equal(await page.evaluate(() => window.game.settings.quality), 'ultra');
  assert.equal(shops.length, 1);
  assert.match(shops[0], /^data\/[a-f0-9]{64}\/ultra\/shops\.json$/);
  assert.equal(missing.size, 0);
  assert.deepEqual(errors, []);
  assert.equal(pending.size, 0);
} finally { await browser.close(); }
