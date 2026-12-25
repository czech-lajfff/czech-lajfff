// Sochy Karlova mostu: pokračování z uložené pozice na mostě a „Nová hra“ z téže pozice.
// Všechny podrobnější sochy musí stát před startem, soubor se stáhne jednou a konzole zůstane bez chyb a varování.
// GAME_URL=http://localhost:5173/ node tests/dev/charles-start.mjs [složka]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { waitGameProgress } from '../lib/start-game.mjs';
const out = process.argv[2] ?? 'test-results/charles-start'; await mkdir(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/'); url.searchParams.set('quality', 'medium');
const browser = await launchBrowser(); let bad = 0;
for (const [name, button] of [['pokracovat', '#start-btn'], ['nova', '#new-btn']]) {
  const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage(), errors = [], files = [];
  collectDiagnostics(page, errors); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { if (r.url().includes('sochy-most.bin')) files.push(r.url()); });
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem('prague-life-save', JSON.stringify({ v: 5, pos: [-701.6, 116.4], heading: 0, money: 500 })); }
    let game; const log = window.vymeny = { pred: 0, po: 0, rezervy: 0, start: null };
    Object.defineProperty(window, 'game', { configurable: true, get: () => game, set(g) {
      game = g; const b = g.landmarks.batches, replace = b.replace, reserve = b.reserve, start = g.start;
      b.replace = function (...a) { log[g.started ? 'po' : 'pred']++; return replace.apply(this, a); };
      b.reserve = function (...a) { log.rezervy++; return reserve.apply(this, a); };
      g.start = function (...a) { log.start = log.pred; return start.apply(this, a); };
    } });
  });
  try {
    await page.goto(url.href); await checkRenderer(page);
    await page.locator(button + ':not(.hidden):enabled').click({ noWaitAfter: true, timeout: 120000 * T });
    await waitGameProgress(page, { timeout: 120000 * T });
    const s = await page.evaluate(() => ({ ...window.vymeny, kvalita: window.game.settings.quality, poloha: window.game.player.pos.toArray().map((v) => +v.toFixed(1)), nacteni: Math.round(window.game.loadStats.preloadMs) }));
    console.log(name, JSON.stringify(s), 'stažení', files.length, 'hlášení', errors.length);
    await page.screenshot({ path: `${out}/${name}.png` });
    assert.equal(s.kvalita, 'medium'); assert.equal(s.start, 31, 'všechny sochy před startem'); assert.equal(s.po, 0);
    assert.equal(s.rezervy, 1); assert.equal(files.length, 1); assert.deepEqual(errors, []);
    if (name === 'pokracovat') assert.ok(Math.hypot(s.poloha[0] + 701.6, s.poloha[2] - 116.4) < 5, 'hráč stojí na mostě');
    console.log(name, 'V POŘÁDKU');
  } catch (e) { bad = 1; console.log(name, 'CHYBA', e.message, await page.evaluate(() => JSON.stringify(window.vymeny)).catch(() => '')); }
  await page.context().close();
}
await browser.close(); process.exit(bad);
