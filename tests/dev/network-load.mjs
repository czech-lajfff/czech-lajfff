import { captureScreenshot } from '../lib/screenshot.mjs';
// CPU zátěž při startu: silniční graf a IPR se musejí načíst i po několikasekundovém bloku vlákna.
import { startGame } from '../lib/start-game.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { checkRenderer, describe, engine, launchBrowser, soft } from '../lib/browser.mjs';
import { hasSuccessfulRetry } from '../lib/successful-retry.mjs';

const base = process.env.GAME_URL ?? 'http://localhost:5173/';
const url = new URL(base);
if (soft && !url.searchParams.has('quality')) url.searchParams.set('quality', 'low');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.setDefaultTimeout(180_000);
const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : null;
await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const errors = [];
collectDiagnostics(page, errors);
let sequence = 0;
const requests = new WeakMap(), completed = [], canceled = [];
page.on('request', request => requests.set(request, {
  sequence: ++sequence, generation: 1, pathname: new URL(request.url()).pathname, status: null,
}));
page.on('response', response => {
  const entry = requests.get(response.request());
  if (entry) entry.status = response.status();
  if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`);
});
page.on('requestfinished', request => {
  const entry = requests.get(request);
  if (entry?.status === 200) completed.push(entry);
});
page.on('requestfailed', request => {
  const entry = requests.get(request);
  const error = request.failure()?.errorText ?? '';
  if (entry && (error === 'net::ERR_ABORTED' || error === 'Load request cancelled') &&
      ((entry.status === 200 && (entry.pathname.endsWith('/data/roads.bin') || entry.pathname.includes('/data/ipr-3d/'))) ||
       ((entry.status === null || entry.status === 200) && /\/data\/river(-levels)?\.json$/.test(entry.pathname)))) {
    canceled.push(entry);
  } else errors.push(`request: ${request.url()} ${error}`);
});

try {
  console.log('prohlížeč:', describe(browser));
  await page.goto(url.href);
  await checkRenderer(page);
  // Blok hlavního vlákna přesahuje původní 3/4s pojistky; síťové bajty se během něj mohou
  // dostat do fronty streamu, a nesmějí být zaměněny za zaseknuté spojení.
  await page.evaluate(() => {
    const until = Date.now() + 4500;
    while (Date.now() < until) { /* záměrný tlak na CPU */ }
  });
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page, { ready: false });
  await page.evaluate(() => {
    const until = Date.now() + 4500;
    while (Date.now() < until) { /* záměrná zátěž CPU při stahování střech */ }
  });
  await page.waitForFunction(() => window.game?.roads?.graph !== null, null, { timeout: 180_000 });
  await page.waitForFunction(() => window.game?.world?.stats.loaded > 0, null, { timeout: 180_000 });
  await page.waitForTimeout(10_000);
  const state = await page.evaluate(() => ({
    roads: !!window.game.roads.graph,
    tiles: window.game.world.stats.loaded,
    errors: window.game.world.stats.errors,
    ipr: window.game.world.stats.iprUpgrades,
    keys: [...window.game.world.tiles.keys()],
    roofLevel: window.game.settings.roofDetail,
  }));
  const completedIpr = completed.filter(item => item.pathname.includes('/data/ipr-3d/'));
  const roadsFetched = completed.some(item => item.pathname.endsWith('/data/roads.bin'));
  console.log(`dokončené soubory: roads.bin=${roadsFetched}, IPR=${completedIpr.length}`);
  if (!state.roads || state.errors !== 0 || !roadsFetched || !completedIpr.length)
    errors.push(`stav hry po zátěži: ${JSON.stringify(state)}`);
  console.log('stav po zátěži:', JSON.stringify(state));
} catch (error) {
  errors.push(`výjimka: ${error.message}`);
  await captureScreenshot(page, { path: 'test-results/network-load-error.png' }).catch(() => {});
} finally {
  for (const failed of canceled) {
    if (!hasSuccessfulRetry(failed, completed)) errors.push(`přerušení bez úspěšného opakování: ${failed.pathname}`);
  }
  await browser.close();
}

if (errors.length) {
  console.error('chyby při zátěži:\n  ' + errors.join('\n  '));
  process.exitCode = 1;
} else console.log('✓ síťové načítání přežilo blok vlákna bez chyb v konzoli');
