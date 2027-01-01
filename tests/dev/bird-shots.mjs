// Snímky modelů ptáků: GAME_URL=http://localhost:5174/ node tests/dev/bird-shots.mjs [výstup]
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/birds', base = process.env.GAME_URL ?? 'http://localhost:5173/';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
for (const bird of ['peregrine', 'swift', 'kestrel']) for (const [name, detail] of [['stredni', 1], ['ultra', 3]]) for (const bg of ['light', 'dark']) {
  await page.goto(new URL(`tests/dev/bird-view.html?bird=${bird}&detail=${detail}&bg=${bg}`, base).href);
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 60_000 });
  await page.screenshot({ path: `${out}/${bird}-${name}-${bg === 'light' ? 'svetle' : 'tmave'}.png` });
  console.log(bird, name, bg);
}
if (errors.length) console.log('chyby:', errors.join(' | '));
await browser.close();
process.exit(errors.length ? 1 : 0);
