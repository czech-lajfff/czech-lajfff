// GAME_URL=http://127.0.0.1:5173/ node tests/dev/phone-map-menu-audit.mjs [výstup] [--strict]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/phone-map-menu-audit';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const layouts = [[320, 640, 100], [640, 320, 100], [320, 640, 200], [640, 320, 200]];
const results = [];
const foot = key => `#touch [data-touch="${key}"]`;
const phone = action => `#phone button[data-a="${action}"]`;
const pause = action => `#pause button[data-act="${action}"]`;
const settings = action => `#settings button[data-act="${action}"]`;

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function targets(page, selector, scroll) {
  const values = [];
  for (const el of await page.locator(selector).all()) {
    if (!await el.isVisible()) continue;
    if (scroll) await el.scrollIntoViewIfNeeded({ timeout: 3500 }).catch(() => {});
    const row = await el.evaluate(el => {
      const touchTarget = el.matches('input[type="checkbox"], input[type="radio"]') && el.closest('label') || el;
      const r = touchTarget.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      const issues = [];
      if (r.width < 43.9 || r.height < 43.9) issues.push('cíl pod 44 px');
      if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) issues.push('mimo displej');
      if (!touchTarget.contains(hit)) issues.push(`střed překrývá ${hit?.id || hit?.className?.baseVal || hit?.className || hit?.tagName || 'okraj'}`);
      if (el.textContent.trim() && el.clientWidth && el.scrollWidth > el.clientWidth + 1 && el.matches('button')) issues.push('text tlačítka se nevejde na šířku');
      for (const child of el.querySelectorAll('span')) {
        if (el.matches('button') && child.clientWidth && child.scrollWidth > child.clientWidth + 1) issues.push('text v tlačítku přetéká');
      }
      return { item: el.dataset.v || el.dataset.a || el.dataset.map || el.dataset.act || el.dataset.toggle || el.id || el.getAttribute('aria-label') || el.textContent.trim().slice(0, 60),
        box: [r.width, r.height].map(n => Math.round(n * 10) / 10), issues: [...new Set(issues)] };
    });
    values.push(row);
  }
  return values;
}

async function textState(page, selector) {
  return page.locator(selector).evaluate(el => {
    const bounds = el.getBoundingClientRect(), issues = [];
    if (!el.checkVisibility({ visibilityProperty: true }) || bounds.width <= 0 || bounds.height <= 0) issues.push('text není viditelný');
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) issues.push('text oříznutý v prvku');
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter(r => r.width > 0);
    if (rects.some(r => r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1)) issues.push('znaky mimo viditelný pruh');
    return { item: el.textContent.trim(), box: [bounds.width, bounds.height], issues };
  });
}

async function run(lang) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, locale: lang === 'cs' ? 'cs-CZ' : 'en-GB',
    hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await fixClock(page, [2026, 6, 15, 13]);
    const address = gameUrl();
    address.searchParams.set('lang', lang);
    address.searchParams.set('quality', 'low');
    address.searchParams.set('touch', '1');
    await page.goto(address.href, { waitUntil: 'domcontentloaded' });
    await startGame(page, { input: 'touch', buttonTimeout: 150000, ready: false });
    await page.waitForFunction(() => window.game?.simTime > .1, null, { timeout: 150000 });
    await checkRenderer(page);

    for (const [width, height, zoom] of layouts) {
      const layout = `${lang}-${width}x${height}-${zoom}`;
      const shot = name => page.screenshot({ path: `${out}/${layout}-${name}.png`, timeout: 20000 });
      const record = (stage, rows) => {
        results.push({ layout, stage, rows });
        console.log(layout, stage, JSON.stringify(rows.filter(row => row.issues.length)));
      };
      const measure = async (stage, selector, scroll = false) => record(stage, await targets(page, selector, scroll));
      const tap = async (selector, stage) => {
        try {
          await page.locator(selector).first().tap({ timeout: 4500 });
        } catch (error) {
          record(stage, [{ item: selector, tapFailed: true, issues: [error.message.split('\n')[0]] }]);
          // Po neúspěšném dotyku lze posbírat nezávislé snímky dalších obrazovek.
          await page.locator(selector).first().evaluate(el => el.click(), { timeout: 1500 });
        }
        await settle(page);
      };
      await page.setViewportSize({ width, height });
      await page.evaluate(zoom => { document.documentElement.style.fontSize = zoom + '%'; }, zoom);
      await settle(page);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), `${zoom * .16}px`);

      await tap(foot('map'), 'otevření mapy');
      await page.locator('#bigmap:not(.hidden)').waitFor();
      const mapControls = '#bigmap-tools button, #bigmap-legend button, #bigmap-legend summary, #bigmap-attribution-link';
      if (await page.locator('#bigmap-legend details[open]').count()) await tap('#bigmap-legend summary', 'sbalení legendy');
      await measure('mapa', mapControls, true);
      await tap('#bigmap-legend summary', 'legenda mapy');
      await measure('mapa s legendou', mapControls, true);
      const legend = await page.locator('#bigmap-legend').boundingBox();
      const attribution = await page.locator('#bigmap-attribution').boundingBox();
      const intersect = legend.x < attribution.x + attribution.width && attribution.x < legend.x + legend.width
        && legend.y < attribution.y + attribution.height && attribution.y < legend.y + legend.height;
      record('zdroje u legendy', [{ item: 'zdroje mapy', issues: intersect ? ['zdroje překrývají legendu'] : [] }]);
      await shot('mapa');
      await tap('#bigmap-tools [data-map="in"]', 'přiblížení mapy');
      await tap('#bigmap-tools [data-map="close"]', 'zavření mapy');
      await page.locator('#bigmap.hidden').waitFor({ state: 'attached' });

      // Příprava kroku před nákupem, samotný nákup i zápis postupu provádí běžné UI.
      await page.evaluate(() => {
        const g = window.game;
        g.economy.tickets = [];
        g.photo.taken.add('orloj');
        g.trip.load({ done: ['orloj'] });
      });
      await tap(foot('phone'), 'otevření telefonu');
      await measure('telefon nahoře', foot('close'));
      await shot('uvod');
      await measure('aplikace telefonu', `${phone('trip')}, ${phone('tickets')}, ${phone('map')}, ${phone('save')}`, true);
      await tap(phone('trip'), 'Výlet');
      await measure('Výlet', `${phone('home')}, ${phone('tickets')}, ${foot('close')}`, true);
      await shot('vylet');
      await tap(phone('tickets'), 'Jízdenky');
      await measure('ceny jízdenek', '#phone button[data-a="buy"], #phone button[data-a="home"]', true);
      const ticket = '#phone button[data-v="24h"]';
      assert.match(await page.locator(ticket).textContent(), /140/);
      await page.locator(ticket).scrollIntoViewIfNeeded();
      await shot('jizdenky');
      await tap(ticket, 'nákup jízdenky');
      await page.waitForFunction(() => window.game.trip.state.done.includes('ticket'));
      const receipt = await textState(page, '#phone .phone-latest[data-ticket-receipt] > span');
      assert.match(receipt.item, /140/);
      record('potvrzení nákupu', [receipt]);
      await measure('návrat do Výletu', phone('trip'), true);
      await shot('potvrzeni');
      await tap(phone('home'), 'návrat na úvod telefonu');
      await tap(phone('save'), 'uložení');
      await page.locator('#phone .phone-latest > span').filter({ hasText: lang === 'cs' ? /uložen/i : /saved/i }).waitFor();
      record('potvrzení uložení', [await textState(page, '#phone .phone-latest > span')]);
      await shot('ulozeni');
      await tap(foot('close'), 'zavření telefonu');
      await page.locator('#phone.hidden').waitFor({ state: 'attached' });

      await tap(foot('pause'), 'otevření pauzy');
      await measure('pauza', '#pause .pause-panel button:visible', true);
      await page.locator(pause('settings')).scrollIntoViewIfNeeded();
      await shot('pauza');
      await tap(pause('settings'), 'otevření nastavení');
      await page.locator('#settings:not(.hidden)').waitFor();
      await measure('záložky nastavení', '#settings .set-nav button', true);
      const displayTab = '#settings .set-nav button:last-child';
      await tap(displayTab, 'otevření zobrazení a přístupnosti');
      await page.locator(`${displayTab}[aria-current="true"]`).waitFor();
      await shot('oddily');
      await measure('nastavení a zavření', `${settings('close')}, ${settings('more')}, #settings .set-row select:visible, #settings .set-row input:visible`, true);
      await shot('nastaveni');
      await tap(settings('close'), 'zavření nastavení');
      await tap(pause('resume'), 'pokračování ze hry');
      await page.locator('#touch[data-ctx="foot"]').waitFor();
      console.log(layout, 'dokončeno');
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    results.push({ layout: lang, stage: 'nedokončený průchod', rows: [{ item: lang, issues: [error.message] }] });
    await page.screenshot({ path: `${out}/${lang}-chyba.png`, timeout: 10000 }).catch(() => {});
    console.error(lang, error);
  } finally { await page.close(); }
}

try {
  for (const lang of ['cs', 'en']) await run(lang);
} finally {
  await browser.close();
  writeFileSync(`${out}/vysledky.json`, JSON.stringify(results, null, 2) + '\n');
}
assert.ok(results.every(row => row.stage !== 'nedokončený průchod'), 'matice musí doběhnout');
if (process.argv.includes('--strict')) {
  const stages = new Set(['zdroje u legendy', 'potvrzení nákupu', 'záložky nastavení']);
  const failures = results.filter(({ stage, rows }) => rows.some(row => row.tapFailed || (stages.has(stage) && row.issues.length)));
  assert.deepEqual(failures, [], 'dotyky musí projít a opravené prvky musí být dosažitelné');
}
