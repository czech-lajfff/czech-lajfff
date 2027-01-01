// Přepnutí vydání během načítání (#1797): sestavená hra, v níž po jednom chybí každý stahovaný soubor z assets/
// (404 jako od Cloudflare, když stránka a soubory patří jiné verzi). Po každém výpadku musí simulace buď běžet,
// nebo nabídnout obnovení, a po návratu souboru se jím rozjet. Zaseknutí vypíše stav stránky.
// Použití: PW_BROWSER=chromium|firefox|webkit node tests/dev/prod/version-switch.mjs [složka sestavení]
//   [--only=část jména] [--list]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { launchBrowser, checkRenderer, T } from '../../lib/browser.mjs';
import { recordPageState } from '../../lib/page-record.mjs';
import { gameRunning, startGame } from '../../lib/start-game.mjs';

const args = process.argv.slice(2);
const root = resolve(args.find((a) => !a.startsWith('--')) ?? 'dist');
const rootPrefix = root.endsWith(sep) ? root : root + sep;
const only = args.find((a) => a.startsWith('--only='))?.slice(7);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };

let missing = () => false;
let requested = [];
const server = createServer(async (req, res) => {
  const gone = () => { res.writeHead(404, { 'content-type': 'text/html', 'cache-control': 'no-store' }); res.end('<h1>404</h1>'); };
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith('/')) return gone();
    if (path.endsWith('/')) path += 'index.html';
    const file = resolve(root, '.' + path);
    if (!file.startsWith(rootPrefix) || file === root) return gone();
    requested.push(path);
    if (missing(path)) return gone();
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch { gone(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/?quality=low&lang=cs&weather=off`;
const browser = await launchBrowser();

/** Co hráč právě vidí; `null` = ještě se načítá. */
function seen() {
  const shown = (s) => { const e = document.querySelector(s); return !!e && !e.classList.contains('hidden'); };
  if (shown('#crash')) return 'crash';
  if (shown('#retry-btn')) return 'retry';
  if (window.game?.started) return 'started';
  if (shown('#start-btn') && !document.querySelector('#start-btn').disabled) return 'play';
  return null;
}

/** Jeden pokus o start: po tlačítku Hrát počká na běžící simulaci, nebo na nabídku obnovení. */
async function reach(page) {
  const end = Date.now() + 90_000 * T;
  let clicked = false;
  while (Date.now() < end) {
    const state = await page.evaluate(seen).catch(() => null); // během obnovení stránka na okamžik neodpoví
    if (state === 'play' && !clicked) { clicked = true; await startGame(page, { input: 'mouse', ready: false }); }
    if (state === 'retry' || state === 'crash') {
      await page.waitForTimeout(8000); // vlastní obnovení vstupního modulu přijde po 3 s
      const later = await page.evaluate(seen).catch(() => null);
      if (later === 'retry' || later === 'crash') return later;
    }
    if (state === 'started') {
      try {
        await page.evaluate(() => { window.__startGameProgress = null; });
        await page.waitForFunction(gameRunning, 6, { timeout: 30_000 * T, polling: 100 });
        await page.waitForTimeout(3000);
        return await page.evaluate(seen) === 'started' ? 'running' : await page.evaluate(seen);
      } catch { /* posoudí další kolo */ }
    }
    await page.waitForTimeout(500);
  }
  return 'hang';
}

async function scenario(name, gone) {
  const context = await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const record = recordPageState(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  missing = gone;
  requested = [];
  const started = Date.now();
  let result, after = '';
  try {
    await page.goto(url, { waitUntil: 'commit' });
    result = await reach(page);
    if (result === 'retry' || result === 'crash') {
      missing = () => false;
      await page.click(result === 'crash' ? '#crash-reload' : '#retry-btn', { noWaitAfter: true });
      await page.waitForTimeout(2000);
      after = await reach(page);
    }
    const ok = result === 'running' || after === 'running';
    console.log(`${ok ? 'OK ' : 'CHYBA'} ${name}: ${result}${after ? ` → po obnovení ${after}` : ''} (${Math.round((Date.now() - started) / 1000)} s)`);
    if (!ok) {
      console.log(await record.report());
      console.log('  text:', await page.evaluate(() => document.querySelector('#loading-text')?.textContent ?? null).catch(() => null));
      console.log('  chyby:', [...new Set(errors)].slice(0, 5));
    }
    return ok;
  } finally {
    record.stop();
    missing = () => false;
    await context.close();
  }
}

// seznam souborů dá jeden čistý start
let all = [];
{
  const context = await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const page = await context.newPage();
  requested = [];
  await page.goto(url);
  console.log('vykreslovač:', await checkRenderer(page));
  const result = await reach(page);
  if (result !== 'running') throw new Error(`Čistý start neprošel: ${result}`);
  await page.waitForTimeout(5000);
  all = [...new Set(requested.filter((p) => p.startsWith('/assets/') && /\.(js|css|wasm)$/.test(p)))];
  await context.close();
}
console.log(`souborů: ${all.length}\n  ${all.join('\n  ')}`);

let failures = 0;
if (!args.includes('--list')) {
  const cases = [['všechny soubory jiné verze', (p) => p.startsWith('/assets/')], ...all.map((file) => [file, (p) => p === file])];
  for (const [name, gone] of cases) if (!only || name.includes(only)) failures += await scenario(name, gone) ? 0 : 1;
}
await browser.close();
server.close();
console.log(failures ? `Neprošlo: ${failures}` : 'Vše prošlo.');
process.exit(failures ? 1 : 0);
