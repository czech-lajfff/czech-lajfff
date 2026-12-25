// Podrobné nastavení grafiky: prvky Ultra, hledání, obnovení, rozvržení na počítači a na telefonu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/graphics-menu.mjs <složka>
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/graphics-menu';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
for (const [name, options] of [['pc', { viewport: { width: 1280, height: 720 } }], ['telefon', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }]]) {
  const page = await (await browser.newContext({ locale: 'cs-CZ', ...options })).newPage();
  page.setDefaultTimeout(60_000 * T);
  page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await checkRenderer(page);
  // Seznam se ukáže s efekty Ultra; kreslit je tu není potřeba, změny se proto jen zapisují.
  await page.evaluate(() => { const g = window.game; g.applySettings = () => {}; g.setSettings({ ...g.settings, quality: 'custom', ultraEffects: true }); g.openSettings(true); });
  const visible = () => page.locator('.set-part:visible').count();
  const total = await visible();
  check(total >= 19, `${name}: ${total} prvků`);
  await page.locator('#set-parts').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.getElementById('set-parts').scrollIntoView());
  await page.screenshot({ path: `${out}/${name}-prvky.png` });
  await page.fill('#set-parts-find', 'stiny');
  check(await visible() >= 2 && await visible() < 6, `${name}: hledání bez diakritiky`);
  await page.click('[data-part="fineShadows"]');
  check(await page.evaluate(() => window.game.settings.ultraOff.join() === 'fineShadows' && document.getElementById('set-parts-find').value === 'stiny'), `${name}: prvek vypnutý, hledaný text zůstal`);
  await page.screenshot({ path: `${out}/${name}-hledani.png` });
  await page.fill('#set-parts-find', 'rozliseni');
  const rows = () => page.locator('#set-graphics-details .set-row:visible').count();
  check(await visible() === 0 && await rows() >= 2 && await page.isVisible('[data-toggle="autoResolution"]'), `${name}: hledání najde i položky mimo Ultra`);
  await page.fill('#set-parts-find', 'xyz');
  check(await page.isVisible('#set-parts-none'), `${name}: prázdný výsledek se vysvětlí`);
  await page.press('#set-parts-find', 'Escape');
  check(await visible() === total && await page.evaluate(() => window.game.settingsMenu.open), `${name}: Esc smaže hledání, nabídka zůstane`);
  await page.click('#set-parts-reset');
  check(await page.evaluate(() => !window.game.settings.ultraOff.length && document.querySelector('[data-part="fineShadows"]').checked), `${name}: obnovení zapne vše`);
  const small = await page.evaluate(() => [...document.querySelectorAll('.set-part')].filter((r) => r.getBoundingClientRect().height < 44).length);
  check(!small, `${name}: řádky mají aspoň 44 px`);
  const demands = () => page.locator('.set-demand:visible').allTextContents();
  check((await demands()).length === total + 13 && (await demands()).every((x) => x.startsWith('Náročnost')), `${name}: náročnost u každé volby`);
  await page.evaluate(() => { localStorage.setItem('prague-life-benchmark', '{"parts":{"ao":2.34,"grade":0,"trees":3.1,"people":0.7,"bloom":0.2}}'); window.game.openSettings(true); });
  check((await demands()).filter((x) => x.includes('Na tomto zařízení')).length === 5, `${name}: po benchmarku změřené ms`);
  check(await visible() === total && (await page.locator('#set-parts fieldset').first().locator('[data-part]').evaluateAll((b) => b.map((x) => x.dataset.part).join())) === 'trees,ao,people', `${name}: nejnáročnější prvky jsou nahoře`);
  await page.evaluate(() => document.getElementById('set-parts').scrollIntoView());
  await page.screenshot({ path: `${out}/${name}-ms.png` });
  await page.selectOption('#set-sharpness', '4');
  await page.selectOption('#set-lamp-detail', 'medium');
  await page.fill('[data-k="shadowRange"]', '150');
  check(await page.evaluate(() => { const s = window.game.settings; return s.textureSharpness === 4 && s.lampDetail === 'medium' && s.shadowRange === 150; }), `${name}: ostrost, lampy a dohled stínů`);
  await page.locator('#set-sharpness').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${out}/${name}-volby.png` });
  const foot = () => page.evaluate(() => { const b = [...document.querySelectorAll('#settings .menu-buttons button')].filter((x) => x.offsetParent); return { n: b.length, rows: new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size, wide: b.some((x) => x.scrollWidth > x.clientWidth) }; });
  const closed = await foot();
  check(closed.rows === 1 && !closed.wide && closed.n === (name === 'pc' ? 3 : 2), `${name}: patička na jednom řádku`);
  if (name !== 'pc') {
    await page.click('#settings [data-act="more"]');
    const opened = await foot();
    check(opened.rows === 2 && opened.n === 4 && !opened.wide, `${name}: Další otevře zbylá tlačítka`);
    await page.screenshot({ path: `${out}/${name}-dalsi.png` });
  }
  await page.context().close();
}
await browser.close();
process.exit(failed ? 1 : 0);
