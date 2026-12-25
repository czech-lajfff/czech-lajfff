// Rozcestník oddílů v nastavení (#1348): označený oddíl odpovídá tomu, co je v seznamu vidět, česky i anglicky, na počítači i telefonu.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/settings-nav.mjs [složka na snímky]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const browser = await launchBrowser(), errors = [];
try {
  for (const phone of [false, true]) {
    const context = await browser.newContext(phone
      ? { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, locale: 'cs-CZ' }
      : { viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    const page = await context.newPage();
    page.setDefaultTimeout(120_000 * T);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(gameUrl().href);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
    await checkRenderer(page);
    await startGame(page, { input: phone ? 'touch' : 'keyboard' });
    await page.evaluate(() => window.game.setPaused(true));
    const device = phone ? 'telefon' : 'pc';
    const state = async () => {
      // událost scroll přijde až se snímkem, na softwarovém WebGL i po stovkách milisekund
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
      return page.evaluate(() => {
        const body = document.querySelector('.set-body'), nav = document.querySelector('.set-nav').getBoundingClientRect(), top = body.getBoundingClientRect().top;
        const marked = [...document.querySelectorAll('.set-nav [aria-current=true]')], r = marked[0]?.getBoundingClientRect();
        return { marked: marked.map(b => b.textContent), scroll: body.scrollTop,
          visible: !!r && r.left >= nav.left - 1 && r.right <= nav.right + 1 && r.top >= nav.top - 1 && r.bottom <= nav.bottom + 1,
          heads: [...body.querySelectorAll('section h3')].map(h => ({ text: h.textContent, top: Math.round(h.getBoundingClientRect().top - top) })) };
      });
    };
    const check = async (lang, graphics, sound) => {
      const at = `${device} ${lang}`;
      const first = await state();
      assert.deepEqual(first.marked, [graphics], `${at}: na začátku je označená grafika`);
      assert.equal(first.visible, true, `${at}: označený oddíl je v rozcestníku vidět`);
      if (out) await page.screenshot({ path: `${out}/nastaveni-${lang}-${device}.jpg`, type: 'jpeg', quality: 86 });
      await page.locator('.set-nav button', { hasText: sound }).click();
      const clicked = await state(), head = clicked.heads.find(h => h.text === sound);
      assert.deepEqual(clicked.marked, [sound], `${at}: po kliknutí je označený zvuk`);
      assert.ok(head.top >= -2 && head.top <= 24, `${at}: nadpis zvuku je nahoře (${head.top} px)`);
      await page.evaluate(() => { document.querySelector('.set-body').scrollTop = 0; });
      assert.deepEqual((await state()).marked, [graphics], `${at}: po návratu nahoru je označená grafika`);
      await page.evaluate(() => { const b = document.querySelector('.set-body'); b.scrollTop = b.scrollHeight; });
      const end = await state();
      assert.deepEqual(end.marked, [end.heads.at(-1).text], `${at}: na konci je označený poslední oddíl`);
      assert.equal(end.visible, true, `${at}: poslední oddíl je v rozcestníku vidět`);
    };
    const text = () => page.evaluate(async () => { const { t } = await import('/src/i18n/index.ts'); return [t('set.graphics'), t('set.sound')]; });
    await page.locator('#pause [data-act="settings"]').click();
    await check('cs', ...await text());
    // jazyk se mění v otevřeném nastavení; posun zůstane na konci seznamu
    await page.locator('#set-lang').selectOption('en');
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    const after = await state();
    if (after.scroll > 0) assert.notDeepEqual(after.marked, [after.heads[0].text], `${device}: po změně jazyka označení odpovídá posunu`);
    await page.evaluate(() => { document.querySelector('.set-body').scrollTop = 0; });
    await check('en', ...await text());
    await context.close();
    console.log('✓', device);
  }
} finally { await browser.close(); }
assert.deepEqual(errors, []);
