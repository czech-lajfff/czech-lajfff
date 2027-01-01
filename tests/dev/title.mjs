import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, gameUrl, checkRenderer, engine } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width:1280, height:720 }, reducedMotion:'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push([m.text(),m.location()]); });
  const url = gameUrl({ title:true });
  url.searchParams.set('lang','cs');
  url.searchParams.set('quality','medium');
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  const start = page.locator('#start-btn');
  await start.waitFor({ timeout:180000 });
  await clearWeather(page);
  await page.waitForFunction(() => window.game.world.lodDone, null, { timeout: 180000 });
  assert.equal(await page.evaluate(() => window.game.audio.context), null, 'zvuk čeká na první uživatelskou akci');
  console.log('Načtení do nabídky (ms):', await page.evaluate(() => Math.round(game.loadStats.bootMs)));
  mkdirSync('test-results', {recursive:true});
  if (process.env.TITLE_BASELINE) {
    await page.screenshot({path:'test-results/title-before.jpg'});
  } else {
    assert.equal(await start.textContent(),'Spustit');
    const cards = page.locator('#title-modes .title-card');
    assert.equal(await page.locator('#title-modes > .title-card').count(), 6, 'v registru se vykreslí všechny režimy jako karty');
    assert.equal(await page.locator('#title-modes').isVisible(), true, 'nabídka režimů je viditelná hned');
    assert.equal(await page.locator('#title-modes [data-mode="real-life"]').getAttribute('aria-current'), 'true');
    assert.equal(await page.locator('#title-planned').isVisible(), false, 'připravované režimy jsou sbalené');
    assert.ok(await page.locator('#loading .loading-inner').evaluate(el => el.scrollHeight <= el.clientHeight), 'nabídka se vejde bez posouvání');
    await page.screenshot({path:`test-results/title-${engine}.jpg`});
    const more = page.locator('[aria-controls="title-more-actions"]');
    await more.click();
    await page.locator('#title-planned-button').click();
    for (const card of await cards.all()) {
      assert.ok(await card.locator('.title-card-icon path').count() === 1, 'karta má vlastní přístupně skrytý piktogram');
      assert.ok((await card.locator('.title-card-name').innerText()).trim());
      assert.ok((await card.locator('.title-card-detail').innerText()).trim());
      assert.ok((await card.locator('.title-card-state').innerText()).trim());
    }
    assert.equal(await page.locator('#loading .loading-inner').evaluate(el => {
      const { backdropFilter, backgroundColor } = getComputedStyle(el);
      return backdropFilter === 'none' && backgroundColor === 'rgba(0, 0, 0, 0)';
    }), true, 'nabídka je bez panelu a rozostření plátna');
    const expectedLinks = await page.evaluate(async () => {
      const { links } = await import('/src/core/links.ts');
      return ['./data/LICENSE-DATA.md', links.repo, links.site].map(url => new URL(url, location.href).href);
    });
    assert.deepEqual(await page.locator('.title-ready footer a').evaluateAll(nodes => nodes.map(a => a.href)),
      expectedLinks, 'patička používá adresy projektu včetně výchozích');
    await more.click();
    await page.waitForFunction(() => window.game.audio.context?.state === 'running', null, {timeout:10000});
    await page.waitForFunction(() => window.game.city.ambience.env.height > 200 && window.game.city.ambience.levels.wind > 0);
    assert.ok(await page.evaluate(() => window.game.audio.ambientVolume > 0), 'panoramatický zvuk používá hlasitost ambientu v nastavení');
    await page.evaluate(() => window.game.audio.distantHourBell());
    assert.equal(await page.locator('#title-modes').isVisible(), true);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {configurable:true, get:() => true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.game.audio.context?.state === 'suspended', null, {timeout:10000});
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {configurable:true, get:() => false});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.game.audio.context?.state === 'running', null, {timeout:10000});
    assert.equal(await more.getAttribute('aria-expanded'), 'false');
    await more.click();
    assert.equal(await more.getAttribute('aria-expanded'), 'true');
    await page.locator('[data-mode="multiplayer"]').focus();
    await page.keyboard.press('Enter');
    assert.match(await page.locator('#title-more-actions [role=status]').innerText(),/přáteli/);
    assert.equal(await page.evaluate(() => game.started), false, 'oznámený režim hru nespustí');
    await page.locator('#lang-switch [data-lang=en]').click();
    assert.match(await page.locator('#title-more-actions [role=status]').innerText(),/friends/);
    assert.match(await page.locator('#title-modes [data-mode="real-life"] .title-card-detail').innerText(), /real time and weather/i);
    await page.locator('#lang-switch [data-lang=cs]').click();
    await page.keyboard.press('Escape');
    assert.equal(await more.getAttribute('aria-expanded'), 'false', 'Escape zavře dodatečné volby');
    assert.equal(await more.evaluate(el => document.activeElement === el), true);
    const {calls,triangles} = await page.evaluate(async () => {
      const {renderTitleFrame} = await import('/src/ui/TitleScreen.ts');
      let calls = 0, triangles = 0;
      for (let seconds = 0; seconds < 150; seconds += 5) {
        renderTitleFrame(game, seconds, 0);
        calls = Math.max(calls, game.renderer.info.render.calls);
        triangles = Math.max(triangles, game.renderer.info.render.triangles);
      }
      return {calls,triangles};
    });
    console.log({calls,triangles});
    assert.ok(calls <= 150 && triangles > 0 && triangles <= 400000);
    await page.setViewportSize({width:390,height:844});
    await more.click();
    await page.locator('[aria-controls="title-credits"]').click();
    assert.match(await page.locator('#title-credits').innerText(), /ODbL/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({width:844,height:390});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('#title-credits header button').click();
    await page.locator('#title-credits').waitFor({ state: 'hidden' });
    await more.click();
    assert.ok(await page.locator('#start-btn').isVisible(), 'hlavní akce zůstane dostupná i v nízkém okně');
    await page.setViewportSize({width:1280,height:720});
    await page.evaluate(() => { window.__titleAudioContext = window.game.audio.context; });
    await startGame(page, { input: 'mouse' });
    await page.waitForFunction(() => game.started);
    assert.equal(await page.evaluate(() => window.game.audio.context === window.__titleAudioContext), true, 'ambientní kontext plynule pokračuje do hry');
    await page.evaluate(() => { game.economy.money = 1234; game.setPaused(true); });
    await page.locator('#pause [data-act="title"]').click();
    await page.locator('#loading.title-ready').waitFor({timeout:180000});
    assert.equal(await start.textContent(),'Pokračovat');
    const savedMoney = await page.evaluate(() => game.constructor.loadSave().money);
    assert.ok(savedMoney >= 1234); // ruční uložení může přidat odměnu za krok výletu
    page.once('dialog', d => d.dismiss());
    await page.locator('#new-btn').click();
    assert.ok(await start.isVisible());
    await startGame(page, { input: 'mouse' });
    assert.equal(await page.evaluate(() => game.economy.money), savedMoney);
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
