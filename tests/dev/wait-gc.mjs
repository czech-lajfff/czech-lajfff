// Cílený běh čekání na simulaci: během krátkého waitSim opakovaně vynutí úklid paměti přes CDP.
// Starý pomocník drží příslib přes protokol, nový čte simTime dotazováním.
// Běh 15× starý a 15× nový na S14 (28. 12. 2026) skončil 15/15 bez „Promise was collected“;
// příčina té chyby tím doložená není.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/wait-gc.mjs --helper=old|new [--runs=15] [--seconds=1.5]
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const helper = arg('helper', 'new');
const runs = Number(arg('runs', 15));
const seconds = Number(arg('seconds', 1.5));
if (helper !== 'old' && helper !== 'new') throw new Error(`Neznámý pomocník ${helper}`);

const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 960, height: 600 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('quality', 'low');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page);
await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });

const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.enable');

const waitOld = (s) => page.evaluate((seconds) => window.game.waitSim(seconds), s);
const waitNew = (s) => waitForSim(page, s, 60_000 * T);

let collected = 0, failed = 0, passed = 0;
for (let i = 1; i <= runs; i++) {
  const start = await page.evaluate(() => window.game.simTime);
  let stop = false;
  const gc = (async () => {
    let n = 0;
    while (!stop) {
      await cdp.send('HeapProfiler.collectGarbage');
      n++;
      await page.waitForTimeout(40);
    }
    return n;
  })();
  let error = null;
  try {
    if (helper === 'old') await waitOld(seconds);
    else await waitNew(seconds);
  } catch (e) {
    error = e;
  } finally {
    stop = true;
  }
  const gcCount = await gc;
  const end = await page.evaluate(() => window.game.simTime).catch(() => NaN);
  const advanced = Number.isFinite(end) && end + 1e-6 >= start + seconds;
  const text = error ? String(error.message ?? error) : '';
  const wasCollected = /Promise was collected/i.test(text);
  if (wasCollected) collected++;
  if (error || !advanced) {
    failed++;
    console.log(`✘ ${helper} ${i}/${runs}: ${text || `simTime ${start.toFixed(2)} → ${end}`} (úklidů ${gcCount})`);
  } else {
    passed++;
    console.log(`✔ ${helper} ${i}/${runs}: simTime ${start.toFixed(2)} → ${end.toFixed(2)} (úklidů ${gcCount})`);
  }
}

console.log(`výsledek ${helper}: ${passed} prošlo, ${failed} selhalo, Promise was collected ${collected}×`);
if (errors.length) console.log('CHYBY V KONZOLI:\n' + errors.join('\n'));
await browser.close();
if (failed || (helper === 'new' && collected)) process.exit(1);
