// Režim Jízda (#1809): paměť po opakované výměně prostředků. Po zahřívacím kole nesmí geometrie a textury růst o víc než 10 %.
// GAME_URL=http://localhost:5173/ PW_GL=mesa xvfb-run -a node tests/dev/ride-memory.mjs [VÝSTUP] [--rounds=6]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';

const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/ride-memory';
const rounds = Number(process.argv.find(a => a.startsWith('--rounds='))?.slice(9) ?? 6);
// porovnává se s druhým kolem, první je zahřívací
if (!(rounds >= 2)) throw new Error('--rounds musí být aspoň 2');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: false });
console.log(describe(browser));
const page = await (await browser.newContext({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' })).newPage();
page.setDefaultTimeout(300000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('mode', 'ride');
url.searchParams.set('quality', 'low');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#ride-picker[open]', { timeout: 420000 });
const cdp = await page.context().newCDPSession(page);
const rows = [];
for (let round = 1; round <= rounds; round++) {
  for (const id of ['hatchback', 'ebike', 'fire', 'skateboard', 'sedan']) {
    if (!await page.$('#ride-picker[open]')) await page.keyboard.press('Enter');
    await page.waitForSelector('#ride-picker[open]');
    await page.click(`#ride-picker button[data-ride="${id}"]`);
    await page.waitForFunction(() => !document.querySelector('#ride-picker[open]'), null, { timeout: 200000 });
    await page.evaluate(() => window.game.waitSim(1));
  }
  await cdp.send('HeapProfiler.collectGarbage');
  const row = await page.evaluate(() => ({ ...window.game.renderer.info.memory,
    heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576),
    summoned: window.game.vehicles.vehicles.filter(v => v.godSummoned).length }));
  rows.push({ round, ...row });
  console.log(JSON.stringify(rows.at(-1)));
}
writeFileSync(`${out}/pamet.json`, JSON.stringify(rows, null, 1));
await browser.close();
const first = rows[1], last = rows.at(-1);
const ok = !errors.length && last.summoned <= 1 && ['geometries', 'textures', 'heapMB'].every(k => last[k] <= first[k] * 1.1);
console.log(errors.slice(0, 5));
console.log(ok ? 'RIDE-MEMORY: OK' : 'RIDE-MEMORY: CHYBY');
process.exit(ok ? 0 : 1);
