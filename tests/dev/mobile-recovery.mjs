// Na jednorázovém profilu Chromia. První běh s argumentem "mereni" ověří cenu zápisu.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/mobile-recovery';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const ctx = await browser.newContext({ viewport: { width: 808, height: 360 }, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/142.0.0.0 Mobile Safari/537.36', locale: 'cs-CZ' });
  await ctx.addInitScript(() => {
    if (location.protocol === 'about:') return;
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    if (!localStorage.getItem('prague-life-settings')) localStorage.setItem('prague-life-settings',
      JSON.stringify({ v: 4, quality: 'medium', qualityChosen: true, weather: 'climate', muted: true }));
  });
  const url = gameUrl();
  url.searchParams.set('weather', 'climate');
  const open = async () => {
    const page = await ctx.newPage();
    await page.goto(url.href);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300000 * T });
    return page;
  };
  const page = await open();
  await startGame(page, { input: 'touch' });
  const cdp = await ctx.newCDPSession(page);
  if (process.argv[3] === 'mereni') {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const result = await page.evaluate(() => {
      const g = window.game, samples = [];
      // Velký syntetický postup, pouze v tomto dočasném kontextu.
      for (let i = 0; i < 5000; i++) g.photo.taken.add('praha-pamatka-' + i);
      for (let i = 0; i < 20; i++) {
        const start = performance.now();
        if (!g.save()) throw Error('Nelze uložit');
        samples.push(performance.now() - start);
      }
      const raw = localStorage.getItem('prague-life-save');
      return { bytes: new TextEncoder().encode(raw).length, photos: JSON.parse(raw).photos.length,
        samples, max: Math.max(...samples) };
    });
    console.log(JSON.stringify(result));
    assert.ok(result.photos >= 5000);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  } else {
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save')));
    const hide = value => page.evaluate(v => {
      if (v) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
    await page.evaluate(async () => {
      const g = window.game;
      g.input.setVirtual('KeyW', 1);
      await g.waitSim(1);
      g.input.setVirtual('KeyW', 0);
      await g.waitSim(0.5);
    });
    const money = await page.evaluate(() => {
      const g = window.game;
      if (!g.economy.spend(1, 'Test')) throw Error('Platba selhala');
      return g.economy.money;
    });
    await page.waitForFunction(value => JSON.parse(localStorage.getItem('prague-life-save'))?.money === value, money);
    await hide(true);
    const first = await saved();
    assert.ok(first.savedAt);
    await hide(false);
    await page.waitForFunction(time => Date.now() > Date.parse(time), first.savedAt);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    const last = await saved();
    assert.notEqual(last.savedAt, first.savedAt);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('prague-life-start:') &&
      JSON.parse(localStorage.getItem(k)).state === 'running'), null, { timeout: 240000 * T });
    console.log('Oba odchody a ověřený běh OK');
    const crashed = page.waitForEvent('crash');
    cdp.send('Page.crash').catch(() => {});
    await crashed;
    await page.close();
    url.searchParams.set('title', '1');
    const next = await open();
    const offer = next.locator('#mobile-recovery');
    await offer.waitFor();
    assert.equal(await next.evaluate(() => window.game.settings.quality), 'medium');
    const shots = await ctx.newCDPSession(next);
    for (const [name, width, height, deviceScaleFactor] of [
      ['pixel-vyska', 360, 808, 3], ['pixel-sirka', 808, 360, 3],
      ['legion-vyska', 800, 1280, 2], ['legion-sirka', 1280, 800, 2],
    ]) {
      await shots.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: true });
      for (const before of [true, false]) {
        await offer.evaluate((el, hidden) => { el.hidden = hidden; }, before);
        const { data } = await shots.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(`${out}/${before ? 'pred-' : ''}${name}.png`, Buffer.from(data, 'base64'));
      }
    }
    await shots.send('Emulation.clearDeviceMetricsOverride');
    await shots.detach();
    await offer.getByRole('button', { name: 'Ponechat' }).press('Enter');
    assert.equal(await offer.count(), 0);
    assert.equal(await next.evaluate(() => window.game.settings.quality), 'medium');
    await startGame(next, { input: 'touch' });
    const [x, z] = await next.evaluate(() => [window.game.player.pos.x, window.game.player.pos.z]);
    assert.ok(Math.hypot(x - last.pos[0], z - last.pos[1]) < 0.5);
    console.log('Tvrdé ukončení, Ponechat a poloha OK');
    await next.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await next.close();
    url.searchParams.set('title', '0');
    const helper = await ctx.newPage();
    const blank = new URL('/empty-tab', url).href;
    await helper.route(blank, route => route.fulfill({ contentType: 'text/html', body: '<title>Test</title>' }));
    await helper.goto(blank);
    const mark = () => helper.evaluate(() => localStorage.setItem('prague-life-start:test', JSON.stringify({ level: 'medium', state: 'running' })));
    await mark();
    await helper.evaluate(() => new Promise(resolve => {
      navigator.locks.request('prague-life-start:test', () => new Promise(release => { window.release = release; resolve(); }));
    }));
    const live = await open();
    assert.equal(await live.locator('#mobile-recovery').count(), 0);
    await live.close();
    await helper.evaluate(() => window.release());
    await mark();
    const skip = await open();
    assert.equal(await skip.locator('#mobile-recovery').count(), 0);
    // Po odchodu necháme skutečnou značku uloženého místa v této kartě.
    // Druhý doložený konec stejné kvality nasimulujeme jako v předchozí zkoušce.
    await startGame(skip, { input: 'touch' });
    await skip.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
      sessionStorage.setItem('test-discarded', '1');
    });
    await skip.addInitScript(() => {
      if (!sessionStorage.getItem('test-discarded')) return;
      sessionStorage.removeItem('test-discarded');
      Object.defineProperty(document, 'wasDiscarded', { value: true });
    });
    await mark();
    await skip.reload();
    await waitGameProgress(skip, { timeout: 300000 * T });
    assert.equal(await skip.locator('#mobile-recovery').count(), 0);
    assert.equal(await skip.evaluate(() => window.game.settings.quality), 'medium');
    await skip.reload();
    const lower = skip;
    await lower.waitForSelector('#mobile-recovery', { timeout: 300000 * T });
    console.log('Přímý návrat bez otázky a odložená volba v dalším úvodu OK');
    await lower.getByRole('button', { name: 'Snížit kvalitu', exact: true }).tap();
    assert.equal(await lower.evaluate(() => JSON.parse(localStorage.getItem('prague-life-settings')).quality), 'low');
    await lower.close();
    const confirmed = await open();
    assert.equal(await confirmed.evaluate(() => window.game.settings.quality), 'low');
    assert.equal(await confirmed.locator('#mobile-recovery').count(), 0);
    console.log('Živá karta, opakování a uložené snížení OK');
  }
} finally { await browser.close(); }
