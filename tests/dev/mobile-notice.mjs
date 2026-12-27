// Pořídí dvojice snímků na stejné scéně. Druhý argument „pred“ vynechá požadavky na nový pruh.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/mobile-notice', before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const errors = [];
try {
  for (const [device, w, h, deviceScaleFactor] of [['pixel', 360, 808, 3], ['legion', 800, 1280, 2]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor, locale: 'cs-CZ' });
    page.on('pageerror', e => errors.push(e.message));
    const url = gameUrl();
    url.searchParams.set('quality', 'low');
    await page.goto(url.href);
    await startGame(page, { input: 'touch', buttonTimeout: 300_000 * T });
    const phone = page.locator('#phone'), latest = phone.locator('.phone-latest');
    const save = phone.locator('[data-a=save]');
    const bottom = () => phone.locator('.phone-body').evaluate(el => { el.scrollTop = el.scrollHeight; });
    for (const lang of ['cs', 'en']) {
      await page.evaluate(language => {
        const g = window.game;
        if (g.settings.language !== language) g.setSettings({ ...g.settings, language });
      }, lang);
      for (const [side, width, height] of [['vyska', w, h], ['sirka', h, w]]) {
        const name = [device, side, lang].join('-');
        const shot = step => page.screenshot({path: out + '/' + name + '-' + step + '.png'});
        await page.setViewportSize({width, height});
        await page.tap('[data-touch=phone]');
        await save.waitFor({state:'visible'});
        await bottom();
        await page.waitForTimeout(300);
        const box = await save.boundingBox();
        const pos = [box.x + box.width / 2, box.y + box.height / 2];
        assert(await save.evaluate((b, p) => b.contains(document.elementFromPoint(...p)), pos), name);
        await page.touchscreen.tap(...pos);
        const saved = lang === 'cs' ? 'Postup uložen.' : 'Progress saved.';
        await page.waitForFunction(text => window.game.hud.notices.list[0]?.text === text, saved);
        const compact = !before && device === 'pixel';
        if (compact) await latest.getByText(saved, {exact:true}).waitFor({state:'visible'});
        else assert(!await latest.isVisible());
        await shot('ulozeno');
        // Zkušební data napodobují delší zprávu při otevřeném telefonu.
        const first = lang === 'cs'
          ? 'Příští zastávka je Masarykovo nádraží. Přestoupit můžeš na vlak nebo na další tramvaj.'
          : 'The next stop is Masarykovo nádraží. Change here for a train or another tram service.';
        const text = side === 'vyska' ? first : first + (lang === 'cs'
          ? ' Před přestupem si v telefonu zkontroluj platnost jízdenky.'
          : ' Check that your ticket is still valid before changing services.');
        await page.evaluate(msg => window.game.hud.notify(msg, 'info', 6000), text);
        if (compact) {
          await latest.getByText(text, {exact:true}).waitFor({state:'visible'});
          assert.equal(await latest.getAttribute('aria-hidden'), 'true');
          assert.equal(await page.locator('#hud-notify[role=log], #phone [role=log]').count(), 1);
          assert.equal(await page.locator('#hud-notify').evaluate(el => getComputedStyle(el).opacity), '0');
          assert.deepEqual(await save.boundingBox(), box, name + ' posun tlačítka');
          const line = await latest.locator('span').evaluate(el => el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight));
          assert(Math.abs(line - 2) < .1, name + ' počet řádků ' + line);
        }
        await page.waitForTimeout(350);
        await shot('zprava');
        await phone.locator('[data-a=notices]').tap();
        await phone.locator('.phone-news li').filter({hasText:text}).waitFor({state:'visible'});
        if (compact) {
          await page.evaluate(msg => window.game.hud.notify(msg, 'good'), saved);
          await latest.getByText(saved, {exact:true}).waitFor({state:'visible'});
        }
        await page.tap('[data-touch=close]');
        await phone.waitFor({state:'hidden'});
      }
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('✓ Hlášení po uložení a delší zpráva v obou jazycích');
} finally { await browser.close(); }
