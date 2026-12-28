// Volba grafiky při prvním spuštění: počítač, telefon a 320 px, snímky a uložená volba.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/quality-choice.mjs <složka>
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/quality-choice';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const phone = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
for (const [name, lang, pick, options] of [
  ['pc', 'cs', 'performance', { viewport: { width: 1280, height: 720 } }],
  ['telefon', 'cs', 'high', { viewport: { width: 390, height: 844 }, ...phone }],
  ['maly', 'en', 'ultra', { viewport: { width: 320, height: 568 }, ...phone }],
]) {
  const context = await browser.newContext({ locale: lang === 'cs' ? 'cs-CZ' : 'en-GB', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000 * T);
  page.on('pageerror', (e) => check(false, `chyba stránky: ${e.message}`));
  const url = gameUrl();
  url.searchParams.set('choice', '1');
  await page.goto(url.href);
  await page.waitForSelector('#quality-choice [data-choice]', { timeout: 300_000 * T });
  await checkRenderer(page);
  const before = await page.evaluate(() => ({ auto: window.game.settings.autoQuality, quality: window.game.settings.quality, stored: localStorage.getItem('prague-life-settings') }));
  check(before.auto && before.quality !== 'ultra' && before.stored === null, `${name}: předvolený Výkon (${before.quality} + Auto), nic neuloženo`);
  const layout = await page.evaluate(() => {
    const p = document.querySelector('.choice-panel').getBoundingClientRect();
    return { fits: p.left >= 0 && p.right <= innerWidth && p.top >= 0 && p.bottom <= innerHeight, focus: document.activeElement?.dataset.choice, small: [...document.querySelectorAll('[data-choice]')].some((b) => b.getBoundingClientRect().height < 44) };
  });
  check(layout.fits && !layout.small && layout.focus === 'performance', `${name}: panel se vejde, tlačítka aspoň 44 px (${JSON.stringify(layout)})`);
  await page.screenshot({ path: `${out}/${name}-volba.png` });
  const other = lang === 'cs' ? 'en' : 'cs';
  for (const l of [other, lang]) await page.click(`#quality-choice [data-lang="${l}"]`);
  check(await page.evaluate((l) => window.game.settings.language === l && localStorage.getItem('prague-life-settings') === null, lang), `${name}: jazyk jde přepnout, do volby se neukládá`);
  if (!options.hasTouch) {
    const focused = () => page.evaluate(() => document.activeElement?.dataset.choice ?? document.activeElement?.dataset.lang ?? document.activeElement?.tagName);
    await page.focus('[data-choice="performance"]');
    await page.keyboard.press('ArrowDown');
    const down = await focused();
    await page.focus(`#quality-choice [data-lang="en"]`);
    await page.keyboard.press('Tab');
    const wrapped = await focused();
    check(down === 'high' && wrapped === 'performance', `${name}: šipky mění volbu a Tab zůstane v dialogu (${down}, ${wrapped})`);
  }
  await page.focus('[data-choice="performance"]');
  if (options.hasTouch) await page.tap(`[data-choice="${pick}"]`);
  else await page.keyboard.press('Enter');
  await page.waitForSelector('#start-btn:not(.hidden)');
  const after = await page.evaluate(() => { const s = window.game.settings; return { auto: s.autoQuality, quality: s.quality, chosen: s.qualityChosen, gone: !document.getElementById('quality-choice') }; });
  check(after.gone && after.chosen && after.auto === (pick === 'performance') && (pick === 'performance' ? after.quality !== 'ultra' : after.quality === pick), `${name}: po volbě ${pick} platí ${JSON.stringify(after)}`);
  await page.screenshot({ path: `${out}/${name}-po.png` });
  // HUD se ukáže až s prvním snímkem simulace, ne nad záběrem z úvodní obrazovky
  await page.evaluate(() => {
    const hud = document.getElementById('hud'), seen = window.__hudAt = [];
    new MutationObserver((_, o) => {
      if (hud.classList.contains('hidden')) return;
      seen.push(getComputedStyle(hud).visibility, getComputedStyle(document.getElementById('arriving')).display);
      o.disconnect();
    }).observe(hud, { attributeFilter: ['class'] });
    // odkrytí až po snímku, který prošel simulací (ne během přípravy ulice)
    new MutationObserver((_, o) => {
      if (document.body.classList.contains('awaiting-frame') || !window.game.started) return;
      window.__simAtReveal = window.game.simTime;
      o.disconnect();
    }).observe(document.body, { attributeFilter: ['class'] });
  });
  await startGame(page, { ready: false, input: 'mouse' });
  await page.waitForFunction(() => window.game.started && !document.body.classList.contains('awaiting-frame'), null, { timeout: 300_000 * T });
  const hudAt = await page.evaluate(() => ({ first: window.__hudAt[0], note: window.__hudAt[1], now: getComputedStyle(document.getElementById('hud')).visibility, gone: getComputedStyle(document.getElementById('arriving')).display, sim: window.__simAtReveal }));
  check(hudAt.first === 'hidden' && hudAt.note === 'block' && hudAt.now === 'visible' && hudAt.gone === 'none' && hudAt.sim > 0, `${name}: HUD čeká na první snímek, zatím hláška (${JSON.stringify(hudAt)})`);
  // pauza hned po startu: snímek končí dřív, HUD přesto nesmí zůstat skrytý
  await page.evaluate(() => { const g = window.game; g.setPaused(true); document.body.classList.add('awaiting-frame'); });
  await page.waitForFunction(() => !document.body.classList.contains('awaiting-frame'), null, { timeout: 60_000 * T });
  await page.evaluate(() => window.game.setPaused(false));
  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  check(await page.locator('#quality-choice').count() === 0, `${name}: podruhé se neptá`);
  await context.close();
}
// automatický prohlížeč bez ?choice volbu nepotká
const page = await browser.newPage();
await page.goto(gameUrl().href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
check(await page.locator('#quality-choice').count() === 0, 'bez ?choice se v testu neptá');
await browser.close();
process.exit(failed ? 1 : 0);
