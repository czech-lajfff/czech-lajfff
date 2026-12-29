// #1712: skutečná ztráta kontextu, jen doporučení kvality používá testovací profil karty.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = 'test-results/ultra-start-loss';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ allowContextLoss: true });
try {
  for (const [lang, target] of [['cs', 'high'], ['en', 'high'], ['cs', 'medium']]) {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 }, locale: lang });
    page.setDefaultTimeout(240_000);
    const url = gameUrl();
    url.searchParams.delete('quality');
    url.searchParams.set('lang', lang);
    url.searchParams.set('weather', 'climate');
    await page.addInitScript(([language, quality]) => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
      Object.defineProperty(navigator, 'deviceMemory', { value: 8 });
      const gl = WebGL2RenderingContext.prototype, get = gl.getParameter;
      gl.getParameter = function (key) {
        return key === 0x9246 ? (quality === 'high' ? 'GeForce RTX 3070' : 'Intel UHD 630') : get.call(this, key);
      };
      if (!localStorage.getItem('prague-life-settings')) {
        localStorage.setItem('prague-life-settings', JSON.stringify({ v: 4, quality: 'ultra', qualityChosen: true, language, muted: true }));
      }
      Object.defineProperty(window, 'game', { configurable: true, set(g) {
        Object.defineProperty(window, 'game', { value: g, writable: true });
        if (sessionStorage.getItem('lost')) {
          window.fallCount = 0;
          const tell = g.perfPrompt.tellFall.bind(g.perfPrompt);
          g.perfPrompt.tellFall = (...args) => { window.fallCount++; return tell(...args); };
          return;
        }
        sessionStorage.setItem('lost', '1');
        window.initialQuality = g.settings.quality;
        g.renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
      } });
    }, [lang, target]);
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#crash-reload');
    const state = await page.evaluate(() => [window.initialQuality, window.game.gpuLoss.phase, document.querySelector('#crash-reload').innerText]);
    console.log(lang, state);
    await page.screenshot({ path: out + '/' + lang + '-' + target + '-crash.png' });
    assert.deepEqual(state, ['ultra', 'loading', target === 'medium' ? 'Pokračovat v úrovni Střední' : lang === 'cs' ? 'Pokračovat ve Vysoké' : 'Continue at High quality']);
    assert.match(await page.locator('#crash').innerText(), lang === 'cs' ? /Příčina není známá/ : /cause is unknown/);
    await Promise.all([page.waitForEvent('domcontentloaded'), page.click('#crash-reload')]);
    await page.waitForSelector('#start-btn:not(.hidden)');
    await startGame(page);
    const note = page.locator('#perf-prompt:not([hidden]) p');
    await note.waitFor();
    console.log(lang, await note.innerText());
    assert.equal(await page.evaluate(() => window.game.settings.quality), target);
    assert.match(await note.innerText(), target === 'medium' ? /Minulý běh.*Střední/ : lang === 'cs' ? /Minulý běh.*Vysoká/ : /last run.*High/);
    await page.screenshot({ path: out + '/' + lang + '-' + target + '.png' });
    await page.locator('#perf-prompt [data-perf="keep"]').press('Enter');
    await page.waitForFunction(s => window.game.simTime > s + 1, await page.evaluate(() => window.game.simTime));
    assert.equal(await page.evaluate(() => window.fallCount), 1);
    assert.equal(await note.count(), 0);
    await page.close();
  }
} finally { await browser.close(); }
