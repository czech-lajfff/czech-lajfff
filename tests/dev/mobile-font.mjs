// Stejný průchod před i po úpravě. GAME_URL=… node tests/dev/mobile-font.mjs [složka]
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/mobile-font';
mkdirSync(out, { recursive: true });
const url = gameUrl({ title: true });
url.searchParams.set('choice', '1');
url.searchParams.set('weather', 'climate');
const browser = await launchBrowser();
const sizes = [{ width: 360, height: 800 }, { width: 800, height: 360 }];
const failures = [];

// Nejdřív změřit ořez. scrollIntoView umí posunout i overflow:hidden, kam prst nedojede.
function audit(panel) {
  const bad = [];
  const name = el => el.id || el.className || el.textContent.trim().slice(0, 30);
  for (const el of [panel, ...panel.querySelectorAll('*')]) {
    if (!el.clientWidth || el.matches('svg *, .title-card-state, .set-nav, input, select')) continue;
    if (el.scrollWidth > el.clientWidth + 2) bad.push('šířka ' + name(el) + ' ' + el.scrollWidth + '/' + el.clientWidth);
    if (el.scrollHeight > el.clientHeight + 2 && getComputedStyle(el).overflowY === 'hidden') bad.push('výška ' + name(el));
  }
  for (const el of panel.querySelectorAll('button:enabled, input:enabled, select:enabled, a[href]')) {
    if (!el.getClientRects().length) continue;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!el.contains(hit)) bad.push('nedosažitelné ' + name(el));
  }
  return bad;
}

try {
  for (const lang of ['cs', 'en']) {
    const page = await browser.newPage({ locale: lang === 'cs' ? 'cs-CZ' : 'en-GB',
      viewport: sizes[0], hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    page.on('pageerror', e => failures.push(e.message));
    page.setDefaultTimeout(60_000 * T);
    await fixClock(page);
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.choice-panel', { timeout: 300_000 * T });
    await checkRenderer(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.tap(`.choice-lang [data-lang="${lang}"]`);
    const actual = await page.evaluate(() => [getComputedStyle(document.documentElement).fontSize, game.settings.language]);
    if (actual[0] !== '32px' || actual[1] !== lang) throw new Error('Písmo nebo jazyk: ' + actual);
    async function shots(label, selector) {
      for (const viewport of sizes) {
        const id = `${lang}-${viewport.width}-${label}`;
        await page.setViewportSize(viewport);
        const panel = page.locator(selector);
        await panel.waitFor();
        await panel.evaluate(async el => {
          await document.fonts.ready;
          for (const p of [el, ...el.querySelectorAll('.loading-inner, .set-body, .set-nav, .menu-buttons')]) p.scrollTo(0, 0);
          if (el.querySelector('#set-graphics-more[aria-expanded=true]')) el.querySelector('#set-graphics-more').scrollIntoView({ block: 'start' });
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        await page.screenshot({ path: `${out}/${id}.png` });
        const bad = await panel.evaluate(audit);
        console.log(id, JSON.stringify(bad));
        if (bad.length) failures.push(id);
      }
    }
    await shots('kvalita', '.choice-panel');
    await page.tap('[data-choice=performance]');
    await page.waitForSelector('#start-btn:not(.hidden)');
    await shots('uvod', '#loading.title-ready');
    await page.tap('#settings-btn');
    await shots('nastaveni', '.settings-panel');
    await page.tap('#set-graphics-more');
    await shots('podrobnosti', '.settings-panel');
    for (const viewport of sizes) {
      await page.setViewportSize(viewport);
      const more = page.locator('#settings [data-act=more]');
      if (await more.isVisible()) {
        await more.tap();
        if (!(await page.locator('#set-more button').first().isVisible())) failures.push(`${lang}-${viewport.width} rozbalení`);
        const extra = await page.locator('.settings-panel').evaluate(audit);
        console.log(lang, viewport.width, 'další volby', JSON.stringify(extra));
        if (extra.length) failures.push(`${lang}-${viewport.width} další volby`);
        await more.tap();
      }
      // I původní verze s nulovou výškou záložek musí dokončit snímky pauzy.
      const nav = page.locator('.set-nav');
      if (await nav.evaluate(el => el.clientHeight < 44)) {
        failures.push(`${lang}-${viewport.width} skryté záložky`);
        continue;
      }
      try {
        await nav.locator('button').first().tap({ timeout: 5000 });
        await nav.locator('button').last().tap({ timeout: 5000 });
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error;
        failures.push(`${lang}-${viewport.width} nedosažitelná záložka: ${error.message}`);
        continue;
      }
      const last = await page.locator('.set-body section').last().evaluate(section => {
        const rect = section.getBoundingClientRect(), box = section.parentElement.getBoundingClientRect();
        return rect.top < Math.min(innerHeight, box.bottom) && rect.bottom > Math.max(0, box.top);
      });
      if (!last) failures.push(`${lang}-${viewport.width} poslední oddíl`);
    }
    await page.setViewportSize(sizes[0]);
    await page.tap('#settings [data-act=close]');
    await startGame(page, { input: 'touch' });
    await page.evaluate(() => window.game.setPaused(true));
    await shots('pauza', '.pause-panel');
    await page.close();
  }
} finally { await browser.close(); }
console.log('Závady', failures);
if (failures.length) process.exitCode = 1;
