// GAME_URL=http://localhost:5173/ node tests/dev/touch-prompt-copy.mjs [složka dokladů]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/touch-prompt-copy';
mkdirSync(out, { recursive: true });
const place = { name: 'Staroměstská radnice', time: '18:00', fee: '150 Kč' };
const tram = { what: 'Tramvaj 22', line: '22', headsign: 'Bílá Hora' };
const metro = { station: 'Náměstí Republiky', lines: 'B' };
const stop = { stop: 'Malostranské náměstí', dir: 'Nádraží Hostivař' };
const vehicle = { fee: ' (150 Kč)' };
const price = { price: '350 Kč' };

// Základní městské akce a související tlačítka. car používá samostatný rámeček bez štítku.
const inventory = [
  ['veh.enter', vehicle, 'F', true],
  ['veh.touchEnter', {}, 'car'],
  ['veh.touchEnterFee', { fee: '150 Kč' }, 'car'],
  ['veh.exit', {}, 'car'],
  ['own.strandedPrompt', {}, 'F'],
  ['driverPoints.vehiclePrompt', {}, 'F'],
  ['transit.board', tram, 'E', true, true],
  ['transit.board', { ...tram, headsign: 'Nádraží Hostivař' }, 'E', true],
  ['transit.board', { what: 'Trolejbus 58', line: '58', headsign: 'Palmovka' }, 'E', true, true],
  ['transit.boardUjezd', tram, 'E', true],
  ['transit.historic41.board', { headsign: 'Výstaviště' }, 'E', true, true],
  ['transit.stopBoard', stop],
  ['transit.stopBoardDir', stop],
  ['transit.nightBoard', stop, 'E', true],
  ['transit.trainBoard', metro],
  ['transit.ferryTimetable', { line: 'P1' }],
  ['transit.historic41.timetablePrompt', stop],
  ['metro.enter', metro, 'E', true],
  ['metro.works', metro, 'E', true],
  ['metro.closedLabel', metro, 'E', true],
  ['places.enter', place, 'E', true],
  ['places.enter', { name: 'Radnice' }, 'E', true, true],
  ['places.enterOpen', place, 'E', true],
  ['places.closed', { ...place, hours: 'Zavřeno, otevřeno od 08:00' }, 'note'],
  ['places.climb', place, 'E', true],
  ['klementinum.tourEnter', price, 'E', true],
  ['museum.desk'],
  ['museum.info', {}, 'E', true],
  ['visit.read'],
  ['museum.buy', price, 'button'],
  ['museum.buyEnter', price, 'button'],
  ['ticket.24h', {}, 'button'],
  ['touch.shutter', {}, 'button'],
  ['onboarding.step.ticket', {}, 'note'],
  ['onboarding.fold.photo', {}, 'button'],
  ['photo.cameraOn', { KeyC: 'C' }, 'note'],
  ['courier.pickup'],
  ['courier.bag', {}, 'E', true],
  ['courier.ringBell'],
  ['courier.hand', {}, 'E', true],
  ['drone.pickup'],
];
const results = [];
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, locale: 'cs-CZ', isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15, 13]);
  const address = gameUrl();
  address.searchParams.set('quality', 'low');
  address.searchParams.set('touch', '1');
  await page.goto(address.href, { waitUntil: 'domcontentloaded' });
  await startGame(page, { input: 'touch', buttonTimeout: 150000, ready: false });
  await page.waitForFunction(() => window.game?.simTime > .1, null, { timeout: 150000 });
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.renderer.setAnimationLoop(null);
    if (g.onboarding.active) g.onboarding.toggle();
    for (const text of g.hud.shownNotices.keys()) g.hud.dismissNotice(text);
    document.documentElement.style.fontSize = '200%';
    await document.fonts.ready;
  });

  for (const lang of ['cs', 'en']) {
    const report = await page.evaluate(async ({ lang, inventory }) => {
      const { requestLanguage, setTouchUi, t } = await import('/src/i18n/index.ts');
      const { offerText } = await import('/src/ui/touchLogic.ts');
      const { escapeHtml } = await import('/src/ui/phoneHome.ts');
      await requestLanguage(lang);
      const localize = (key, params, mobile) => {
        setTouchUi(mobile);
        return t(key, params);
      };
      function render(label, kind) {
        const car = kind === 'car';
        const plain = car || kind === 'note' || kind === 'button';
        const key = kind === 'F' ? 'F' : t('touch.use');
        const text = plain ? escapeHtml(label) : offerText({ label }, true, key).prompt;
        window.game.hud.setPrompt(`<span class="offer${car ? ' offer-car-enter' : ''}">${text}</span>`);
        return document.querySelector('#hud-prompt > .offer');
      }
      function lines(el, end) {
        const key = el.querySelector('kbd');
        const range = document.createRange();
        if (key) range.setStartAfter(key);
        else range.setStart(el, 0);
        if (end === undefined) range.setEnd(el, el.childNodes.length);
        else range.setEnd(el.lastChild, end);
        const distinct = new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top)));
        return distinct.size + Number(!!key);
      }
      const rows = inventory.map(([key, supplied = {}, kind = 'E', revised = false, detailRequired = false]) => {
        const params = { ...supplied };
        if (key === 'veh.enter') params.name = localize('own.estate', {}, true);
        if (lang === 'en' && params.what) params.what = params.what.replace('Tramvaj', 'Tram').replace('Trolejbus', 'Trolleybus');
        if (lang === 'en' && params.fee) params.fee = params.fee.replace(/(\d+)\sKč/, 'CZK $1');
        if (lang === 'en' && params.price) params.price = params.price.replace(/(\d+)\sKč/, 'CZK $1');
        if (params.line && params.what) params.service = params.line;
        if (key === 'places.enterOpen') params.hours = localize('hours.until', params, false);
        if (key === 'transit.boardUjezd') params.label = localize('transit.board', { ...params, headsign: 'Újezd' }, false);
        const standard = localize(key, params, false);
        const touch = localize(key, params, true);
        let el = render(standard, kind);
        el.style.setProperty('-webkit-line-clamp', 'unset');
        const originalLines = lines(el);
        window.game.hud.setPrompt(null);
        el = render(touch, kind);
        const maxLines = 3;
        const entry = key === 'places.enter' || key === 'places.enterOpen';
        const core = !revised ? touch
          : entry ? touch.split(': ')[0] + ':'
          : /^transit\.(board|historic41\.board)$/.test(key) ? touch.split(params.headsign)[0].trimEnd()
          : touch.split(' · ')[0];
        const detail = key === 'transit.boardUjezd' ? 'Újezd'
          : key.startsWith('transit.') ? params.headsign
          : entry ? params.name
          : key === 'metro.works' ? (lang === 'cs' ? 'opravy' : 'works')
          : key === 'metro.closedLabel' ? (lang === 'cs' ? 'noci' : 'night')
          : undefined;
        const visible = part => {
          const node = el.lastChild;
          const first = node.textContent.indexOf(part);
          if (first < 0) return false;
          const range = document.createRange();
          range.setStart(node, first);
          range.setEnd(node, first + part.length);
          const rects = [...range.getClientRects()];
          return rects.length > 0 && rects.every(r => r.bottom <= el.getBoundingClientRect().bottom + 1);
        };
        const coreVisible = revised ? visible(core) : undefined;
        const detailVisible = revised && detail ? visible(detail) : undefined;
        el.style.setProperty('-webkit-line-clamp', 'unset');
        const touchLines = lines(el);
        const coreLines = revised ? lines(el, el.lastChild.textContent.indexOf(core) + core.length) : touchLines;
        window.game.hud.setPrompt(null);
        return { key, kind, revised, standard, originalLines, touch, touchLines, core, coreLines, coreVisible, detail, detailVisible, detailRequired, hours: params.hours, maxLines };
      });
      setTouchUi(true);
      const selected = ['transit.board', 'metro.enter', 'museum.info'].map(key => rows.find(r => r.key === key));
      window.game.hud.setPrompt(selected.slice(lang === 'cs' ? 0 : 1, lang === 'cs' ? 2 : 3).map(row =>
        `<span class="offer">${offerText({ label: row.touch }, true, t('touch.use')).prompt}</span>`).join(' '));
      return rows;
    }, { lang, inventory });
    for (const row of report) results.push({ lang, ...row });
    await page.screenshot({ path: `${out}/${lang}-320x640-200.png`, timeout: 20000 });
  }

  for (const key of new Set(results.filter(r => r.revised).map(r => r.key))) {
    assert.ok(results.some(r => r.key === key && r.originalLines > r.maxLines), `${key}: původní znění se vešlo v obou jazycích`);
  }
  const issues = [];
  for (const r of results.filter(r => r.revised)) {
    assert.notEqual(r.standard, r.touch, `${r.lang} ${r.key}: chybí dotykové znění`);
    assert.doesNotMatch(r.touch, /\b(?:hra|game)\b/i);
    if (r.coreLines > r.maxLines || !r.coreVisible) issues.push(`${r.lang} ${r.key}: ${r.core} má ${r.coreLines} řádků`);
    if (r.touchLines > r.originalLines) issues.push(`${r.lang} ${r.key}: zkrácený pokyn má více řádků`);
    if (r.hours) assert.ok(r.touch.includes(r.hours), `${r.lang} ${r.key}: chybí otvírací doba`);
    if (r.detail) assert.ok(r.touch.includes(r.detail), `${r.lang} ${r.key}: chybí ${r.detail}`);
    if (r.detailRequired || /^metro\.(works|closedLabel)$|^transit\.boardUjezd$/.test(r.key)) {
      if (!r.detailVisible) issues.push(`${r.lang} ${r.key}: výpustka zakryla ${r.detail}`);
    }
  }
  assert.deepEqual(issues, []);
  assert.deepEqual(errors, []);
  console.log(`${results.length} změřených znění, ${results.filter(r => r.revised).length} ověření krátkých akcí`);
} finally {
  await browser.close();
  writeFileSync(`${out}/vysledky.json`, JSON.stringify(results, null, 2) + '\n');
}
