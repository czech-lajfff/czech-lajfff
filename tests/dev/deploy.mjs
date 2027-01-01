// Nasazená simulace v prohlížeči (#1216): start, druhé načtení z mezipaměti, konzole bez chyb a bez porušení CSP, přenesená data.
// Použití: GAME_URL=https://… TEST_USER=… TEST_PASSWORD=… node tests/dev/deploy.mjs [--quality=medium] [--seconds=20]
//   jméno a heslo jen z prostředí, bez nich se jde na adresu bez přihlášení; prohlížeč podle tests/lib/browser.mjs
import { parseArgs } from 'node:util';
import { collectDiagnostics } from '../lib/console.mjs';
import { checkRenderer, describe, launchBrowser, soft, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { recordPageState } from '../lib/page-record.mjs';

const { values } = parseArgs({ options: { quality: { type: 'string', default: 'medium' }, seconds: { type: 'string', default: '20' } } });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:8080/');
url.searchParams.set('quality', values.quality);
const { TEST_USER: username, TEST_PASSWORD: password } = process.env;

const browser = await launchBrowser();
console.log('prohlížeč:', describe(browser));
const context = await browser.newContext({
  viewport: { width: 800, height: 450 }, deviceScaleFactor: soft ? 0.5 : 1,
});
// Přihlášení jako v adresním řádku; httpCredentials by v Playwrightu vypnulo mezipaměť prohlížeče.
if (username && password) {
  const login = new URL('/version.json', url);
  Object.assign(login, { username, password });
  const tab = await context.newPage();
  let status;
  try {
    status = (await tab.goto(login.href))?.status();
  } catch {
    // Původní chyba obsahuje adresu i s heslem, proto se nepředává ani jako cause.
    throw new Error('Přihlášení neprošlo, server neodpověděl.');
  } finally {
    await tab.close();
  }
  if (status !== 200) throw new Error(`Přihlášení neprošlo, stav ${status}.`);
}
const page = await context.newPage();
const errors = [];
collectDiagnostics(page, errors, { smokeBrowser: process.env.PW_BROWSER });
let done = [];
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${new URL(r.url()).pathname}`); });
page.on('requestfinished', (r) => { if (r.url().startsWith(url.origin)) done.push(r.sizes().then((s) => s.responseBodySize + s.responseHeadersSize, () => 0)); });
const transfer = async (label) => {
  const sizes = await Promise.all(done);
  console.log(`${label}: ${sizes.length} požadavků, ${(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(2)} MB`);
  done = [];
};

// stav stránky se zapisuje průběžně, vypíše se jen při selhání
const record = recordPageState(page);
try {
  for (const visit of ['první návštěva', 'druhá návštěva']) {
    await page.goto(url.href, { timeout: 60_000 * T });
    if (visit === 'první návštěva') console.log('vykreslovač:', await checkRenderer(page));
    await startGame(page);
    await transfer(`${visit}, do ovládání`);
    await page.waitForTimeout(Number(values.seconds) * 1000);
    await transfer(`${visit}, dalších ${values.seconds} s`);
  }
} catch (error) {
  console.error(await record.report());
  throw error;
}
record.stop();
// Varování hlásí jen Firefox, jednou za načtení (porovnávací hloubková textura s lineárním filtrem, nejspíš stíny). Jen tahle kontrola a jen celé hlášení; ostatní varování WebGL zůstávají chybou.
const depthFilter = 'warning: [JavaScript Warning: "WebGL warning: drawArraysInstanced: Depth texture comparison requests (e.g. `LINEAR`) Filtering, but behavior is implementation-defined, and so on some systems will sometimes behave as `NEAREST`. (warns once)"]';
const known = process.env.PW_BROWSER === 'firefox' ? errors.filter((e) => e === depthFilter).length : 0;
if (known) errors.splice(0, errors.length, ...errors.filter((e) => e !== depthFilter));
if (known) console.log(`Známé varování Firefoxu o hloubkové textuře: ${known}×.`);
const states = errors.length ? await record.report() : '';
await browser.close();
if (errors.length) {
  console.error(states);
  console.error(`CHYBA: ${errors.length} hlášení\n` + [...new Set(errors)].join('\n'));
  process.exit(1);
}
console.log('Bez chyb v konzoli a bez porušení CSP.');
