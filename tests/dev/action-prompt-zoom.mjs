// GAME_URL=http://localhost:5173/ node tests/dev/action-prompt-zoom.mjs [výstup] [pred]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/action-prompt-zoom';
const before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const results = [];
const failures = [];
const prompts = [
  { id: 'beh', offers: [{ key: 'use', label: 'running.interaction' }] },
  { id: 'dvere', offers: [{ key: 'use', text: 'Otevřít dveře vozidla' }] },
  { id: 'dvojice', offers: [{ key: 'use', text: 'Otevřít dveře vozidla' }, { key: 'F', text: 'Přečíst dlouhý nápis na budově' }] },
  { id: 'auto', offers: [{ text: 'Nastoupit do rodinného sedmimístného automobilu', car: true }] },
  { id: 'slovo', offers: [{ key: 'use', text: 'Otevřít Dopravněinformačnícentrum' }], note: 'Zkušební poznámka' },
];
try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 640 }, locale: 'cs-CZ', isMobile: true, hasTouch: true,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15, 13]);
  const address = gameUrl();
  address.searchParams.set('quality', 'low');
  address.searchParams.set('lang', 'cs');
  address.searchParams.set('touch', '1');
  await page.goto(address.href, { waitUntil: 'domcontentloaded' });
  await startGame(page, { input: 'touch', buttonTimeout: 150000, ready: false });
  await page.waitForFunction(() => window.game?.simTime > .1, null, { timeout: 150000 });
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game;
    g.renderer.setAnimationLoop(null);
    if (g.onboarding.active) g.onboarding.toggle();
    for (const text of g.hud.shownNotices.keys()) g.hud.dismissNotice(text);
  });

  for (const [width, height, zoom] of [[320, 640, 200], [360, 800, 200], [320, 640, 100], [640, 320, 200]]) {
    const compact = width < height && zoom === 200;
    await page.setViewportSize({ width, height });
    await page.evaluate(zoom => { document.documentElement.style.fontSize = zoom + '%'; }, zoom);
    for (const fixture of prompts) {
      const expected = await page.evaluate(async ({ offers, note }) => {
        const { offerText } = await import('/src/ui/touchLogic.ts');
        const { t, setTouchUi } = await import('/src/i18n/index.ts');
        const { escapeHtml } = await import('/src/ui/phoneHome.ts');
        setTouchUi(true);
        const labels = offers.map(offer => offer.label ? t(offer.label, { route: 'Stromovka · tříkilometrový okruh' }) : offer.text);
        const html = offers.map((offer, i) => {
          const label = labels[i];
          if (offer.car) return `<span class="offer offer-car-enter">${escapeHtml(label)}</span>`;
          const key = offer.key === 'use' ? t('touch.use') : offer.key;
          return `<span class="offer">${offerText({ label }, true, key).prompt}</span>`;
        }).join(' ');
        window.game.hud.setPrompt(html, note);
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return labels;
      }, fixture);
      const measured = await page.locator('#hud-prompt > .offer').evaluateAll(elements => elements.map(el => {
        const css = getComputedStyle(el);
        const bounds = el.getBoundingClientRect();
        const text = el.lastChild;
        const range = document.createRange();
        const first = text.textContent.search(/\S/);
        range.setStart(text, first);
        range.setEnd(text, first + 1);
        return {
          content: text.textContent.trim(),
          lines: bounds.height / parseFloat(css.lineHeight),
          firstInset: range.getBoundingClientRect().left - bounds.left,
          overflows: el.scrollWidth > el.clientWidth + 1,
          clamp: css.webkitLineClamp,
        };
      }));
      const scenario = `${width}x${height}-${zoom}-${fixture.id}`;
      const issues = [];
      const heightRatio = await page.locator('#hud-prompt').evaluate(el => el.getBoundingClientRect().height / innerHeight);
      if (compact && heightRatio >= 1 / 3) issues.push('panel zabírá třetinu displeje');
      if (!before && fixture.id === 'beh' && expected[0] !== 'Začít běh') issues.push('chybí krátký dotykový popisek');
      if (JSON.stringify(measured.map(o => o.content)) !== JSON.stringify(expected)) issues.push('neúplný text v DOMu');
      for (const o of measured) {
        if (compact && (o.lines > 3.05 || o.clamp !== '3')) issues.push('pokyn přesahuje tři řádky');
        if (compact && Math.abs(o.firstInset) > 1) issues.push('začátek textu je odsazený');
        if (compact && o.overflows) issues.push('text přetéká vodorovně');
        if (!compact && o.clamp === '3') issues.push('limit zasáhl mimo úzký režim');
      }
      console.log(scenario, JSON.stringify(issues));
      results.push({ scenario, measured, heightRatio, issues });
      failures.push(...issues.map(issue => `${scenario}: ${issue}`));
      if (compact) await page.screenshot({ path: `${out}/${scenario}.png`, timeout: 20000 });
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  writeFileSync(`${out}/vysledky.json`, JSON.stringify({ results, failures }, null, 2) + '\n');
}
if (before) assert.ok(failures.length > 0, 'výchozí verze musí reprodukovat problém');
else assert.deepEqual(failures, []);
