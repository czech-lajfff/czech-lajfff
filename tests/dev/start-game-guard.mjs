// Důkaz, že startGame nesplete zamrzlou smyčku ani pád při startu:
// 1. zamrzlá hra (frame je no-op) nesmí projít jako nastartovaná,
// 2. výjimka v každém snímku při startu (FrameGuard → crash screen) nesmí projít.
// Použití: GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/start-game-guard.mjs
import { checkRenderer, launchBrowser, soft } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const T = soft ? 4 : 1;
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 800, height: 450 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
if (!url.searchParams.has('quality')) url.searchParams.set('quality', 'low');
let failed = false;
const check = (ok, message) => { console.log(`${ok ? '✓' : '✗'} ${message}`); if (!ok) failed = true; };

try {
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);

  // 1. zamrzlá smyčka: hra se tváří jako spuštěná, ale frame neudělá nic
  await page.evaluate(() => { window.game.frame = () => {}; });
  let frozen = null;
  try {
    await startGame(page, { input: 'mouse', force: true, timeout: 2_000 });
  } catch (error) {
    frozen = error;
  }
  check(!!frozen && frozen.name === 'TimeoutError', `zamrzlá smyčka: startGame selhal (${frozen?.name ?? 'bez chyby'})`);
  check(await page.evaluate(() => window.game.started && window.game.simTime === 0 && window.game.renderer.info.render.frame === 0),
    'zamrzlá smyčka: started je true, ale simTime ani render.frame se nezvětšily');

  // 2. pád při startu: frame hází výjimku, FrameGuard po 30 selháních ukáže crash screen
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await page.evaluate(() => { window.game.frame = () => { throw new Error('start-game-guard crash'); }; });
  let crashed = null;
  try {
    await startGame(page, { input: 'mouse', force: true, timeout: 8_000 });
  } catch (error) {
    crashed = error;
  }
  check(!!crashed && crashed.name === 'TimeoutError', `pád při startu: startGame selhal (${crashed?.name ?? 'bez chyby'})`);
  await page.waitForSelector('#crash:not(.hidden)', { timeout: 30_000 * T });
  check(await page.locator('#crash:not(.hidden)').count() === 1, 'pád při startu: zobrazená obrazovka pádu');
  check(await page.evaluate(() => window.game.crashed && window.game.simTime === 0), 'pád při startu: crashed=true a simTime stojí');
  console.log(`chyby stránky: ${errors.length}`);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
