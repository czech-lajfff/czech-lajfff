// Hlášení chyb (#1218): z pauzy i z obrazovky pádu na dvě klepnutí, náhled = předaný text, nic neodchází po síti.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/report-bug.mjs [složka snímků]
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/hlaseni';
mkdirSync(out, { recursive: true });
let failed = false;
const check = (ok, msg, info = '') => { console.log(`${ok ? '✓' : '✗'} ${msg}${info ? `: ${info}` : ''}`); if (!ok) failed = true; };
const browser = await launchBrowser();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000 * T);
  const errors = [], sent = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    window.copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => {
      if (window.denyClipboard) throw new DOMException('denied', 'NotAllowedError');
      window.copied.push(text);
    } } });
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300_000 * T });
  await page.waitForTimeout(2000);
  const shot = async (name) => {
    for (const [size, width, height] of [['1280', 1280, 720], ['telefon', 915, 412], ['vyska', 412, 915]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/${name}-${size}.jpg`, type: 'jpeg', quality: 86 });
      for (const act of ['copy', 'download', 'close']) {
        const box = await page.locator(`#report [data-act="${act}"]`).boundingBox();
        check(box && box.y >= 0 && box.y + box.height <= height && box.x + box.width <= width, `${name} ${size}: tlačítko ${act} je celé vidět`);
      }
    }
    await page.setViewportSize({ width: 1280, height: 720 });
  };

  await page.evaluate(() => window.game.setPaused(true));
  // požadavky POST a beacony; streamování města jsou jen GET
  page.on('request', r => { if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`); });
  await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
  await page.locator('#pause [data-act="report"]').click();
  const text = await page.locator('#report-text').textContent();
  await page.evaluate(() => { window.open = url => { window.reportUrl = url; return null; }; });
  await page.click('#report [data-act="github"]');
  const form = new URL(await page.evaluate(() => window.reportUrl));
  check(form.searchParams.get('evidence')?.includes(text), 'formulář z pauzy nese celý náhled');
  check(/^Vydání: (alpha|beta|v)[\w.-]+$/m.test(text), 'značka vydání');
  check(/^Průběh:$/m.test(text) && /^\[\d+ s\] start simulace$/m.test(text), 'průběh od otevření stránky');
  check(/^Verze: \d+\.\d+\.\d+$/m.test(text), 'verze ze sestavení');
  check(/^Sestavení: [0-9a-f]{12}$/m.test(text), 'commit ze sestavení');
  check(/^Prohlížeč: .+\/\d/m.test(text) && /^Grafická karta: (?!neznámé).+/m.test(text) && /^Kvalita: low$/m.test(text), 'prohlížeč, grafická karta a kvalita');
  check(/^Snímky: \d+ FPS/m.test(text) && /^Vykreslení: draw \d+/m.test(text), 'okno telemetrie');
  const pos = await page.evaluate(() => { const p = window.game.player.pos; return [p.x, p.z].map(v => v.toFixed(0)); });
  check(!text.includes(`${pos[0]}, `) && !/pos/i.test(text), 'bez polohy');
  check(await page.evaluate(() => window.copied.length) === 0, 'samotný náhled nic nekopíruje');
  await shot('pauza');
  await page.locator('#report [data-act="copy"]').click();
  await page.waitForFunction(() => window.copied.length === 1);
  check(await page.evaluate(() => window.copied[0]) === text, 'zkopíroval se přesně náhled');
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#report [data-act="download"]').click()]);
  check(await readFile(await file.path(), 'utf8') === text, 'soubor je přesně náhled');
  await page.evaluate(() => { window.denyClipboard = true; });
  await page.locator('#report [data-act="copy"]').click();
  await page.waitForFunction(() => getSelection().toString().length > 50);
  check(true, 'odmítnutá schránka označí text');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#pause:not(.hidden)');
  check(await page.evaluate(() => window.game.paused && document.activeElement?.dataset.act === 'report'), 'Esc vrátí pauzu i fokus');
  // Esc s fokusem mimo panel a Esc bez události klávesnice (ovladač, dotyk) nesmí pustit simulaci pod náhledem
  for (const [how, escape] of [
    ['po klepnutí na nadpis', () => page.keyboard.press('Escape')],
    ['z ovladače', () => page.evaluate(() => window.game.input.press('Escape'))],
  ]) {
    await page.evaluate(() => document.querySelector('#pause [data-act="more"][aria-expanded="false"]')?.click());
    await page.locator('#pause [data-act="report"]').click();
    await page.locator('#report-title').click();
    await escape();
    await page.waitForSelector('#report', { state: 'hidden' });
    await page.waitForTimeout(500);
    check(await page.evaluate(() => window.game.paused) && await page.locator('#pause').isVisible(), `Esc ${how} zavře jen náhled`);
  }
  check(sent.length === 0, 'nic se neodeslalo', sent.join(' '));
  check(errors.length === 0, 'bez chyb v konzoli', errors.join(' | '));

  // pád: skutečná výjimka v každém snímku, hlášení musí nést její název i zásobník
  await page.evaluate(() => {
    // Chyby s dlouhým textem: do adresy nepatří, celé hlášení jde schránkou.
    for (let i = 0; i < 20; i++) window.dispatchEvent(new ErrorEvent('error', { message: i + 'ř'.repeat(220) }));
    window.game.setPaused(false);
    window.game.player.update = () => { throw new TypeError('zkušební pád 12_-3'); };
  });
  await page.waitForSelector('#crash:not(.hidden)');
  await page.screenshot({ path: `${out}/pad.jpg`, type: 'jpeg', quality: 86 });
  check(/(alpha|beta)-\d|v\d/.test(await page.locator('#crash-release').textContent()), 'vydání na obrazovce pádu');
  const direct = page.locator('#crash-github[target="_blank"][rel="noopener"]');
  const href = await direct.getAttribute('href');
  check(new URL(href).searchParams.get('template') === '1-chyba.yml', 'odkaz na formulář chyby');
  const evidence = new URL(href).searchParams.get('evidence') ?? '';
  check(/crash: error/.test(evidence) && !/zkušební|TypeError|ř{9}/.test(evidence), 'adresa formuláře nese jen technická pole bez textů chyb');
  await page.setViewportSize({ width: 320, height: 568 });
  for (const id of ['crash-reload', 'crash-report', 'crash-github']) {
    const box = await page.locator('#' + id).boundingBox();
    check(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 568, id + ' je celý vidět');
  }
  await page.screenshot({ path: out + '/pad-telefon.jpg' });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('#crash-report').click();
  const crash = await page.locator('#report-text').textContent();
  check(crash.includes('TypeError: zkušební pád #') && crash.includes('crash: error'), 'hlášení po pádu nese chybu bez čísla dlaždice');
  // Otevření formuláře zachytíme bez návštěvy GitHubu. Schránka je nejprve zamítnutá.
  await page.evaluate(() => { window.open = url => { window.reportUrl = url; return null; }; });
  for (const missing of [false, true]) {
    await page.evaluate(missing => {
      if (missing) Object.defineProperty(navigator, 'clipboard', { value: undefined });
      getSelection().removeAllRanges();
      window.reportUrl = null;
    }, missing);
    await page.click('#report [data-act="github"]');
    await page.waitForFunction(() => window.reportUrl && getSelection().toString().length > 50);
    check(await page.evaluate(() => window.reportUrl) === href, 'pád a náhled otevírají tutéž adresu');
    check(await page.evaluate(() => new URL(window.reportUrl).pathname.endsWith('/issues/new')
      && document.querySelector('#report [role="status"]').textContent.includes('označený')),
    missing ? 'formulář bez schránky označí hlášení' : 'formulář po odmítnutí schránky označí hlášení');
  }
  await shot('po-padu');
  await page.locator('#report [data-act="close"]').click();
  check(await page.locator('#crash-reload').isVisible(), 'zavření vrátí obrazovku pádu');
} finally { await browser.close(); }
process.exit(failed ? 1 : 0);
