// Jedna stránka po druhé. Režim "pred" slouží jen ke snímkům původního rozložení.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/mobile-editor';
const before = process.argv[3] === 'pred';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const issues = [];
try {
  for (const lang of ['cs', 'en']) {
    const page = await browser.newPage({ locale: lang, viewport: { width: 360, height: 808 }, isMobile: true, hasTouch: true });
    const cdp = await page.context().newCDPSession(page);
    page.on('pageerror', e => issues.push(e.message));
    const url = gameUrl();
    url.searchParams.set('lang', lang);
    url.searchParams.set('quality', 'low');
    url.searchParams.set('weather', 'climate');
    await page.goto(url.href);
    await page.tap('#look-btn', { timeout: 240_000 * T });
    await page.waitForFunction(() => {
      const p = window.game.lookMenu.preview;
      return p?.shown && p.shown === p.avatar && p.renderer.info.render.frame > 3;
    }, null, { timeout: 120_000 * T });
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    for (const [name, width, height, deviceScaleFactor] of [
      ['pixel-vyska', 360, 808, 3], ['pixel-sirka', 808, 360, 3], ['pixel-listy', 808, 288, 3],
      ['uzky', 640, 360, 2], ['maly', 568, 320, 2],
      ['legion-vyska', 800, 1280, 2], ['legion-sirka', 1280, 800, 2],
    ]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: true });
      await settle();
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`${out}/${before ? 'pred' : 'po'}-${lang}-${name}.png`, Buffer.from(data, 'base64'));
      if (before) continue;
      for (const font of ['', '125%']) {
        await page.evaluate(value => { document.documentElement.style.fontSize = value; }, font);
        await settle();
        const errors = await page.evaluate(() => {
          const bad = [], rect = sel => document.querySelector(sel).getBoundingClientRect();
          const panel = rect('.look-panel'), controls = rect('.look-controls');
          const top = Math.max(0, panel.top, controls.top, rect('.look-tabs').bottom);
          const bottom = Math.min(innerHeight, panel.bottom, controls.bottom, rect('.look-panel .menu-buttons').top);
          if (bottom - top < 120) bad.push('viditelná výška voleb ' + (bottom - top));
          const preview = rect('.look-preview');
          if (preview.height < 120 || preview.width < 120) bad.push('náhled');
          for (const b of document.querySelectorAll('.look-view button')) {
            const r = b.getBoundingClientRect();
            if (r.top < preview.top || r.bottom > preview.bottom || r.left < preview.left || r.right > preview.right) bad.push(b.dataset.act);
          }
          for (const b of document.querySelectorAll('.look-panel button')) {
            if (b.getClientRects().length && Math.min(b.offsetHeight, b.offsetWidth) < 44) bad.push(b.outerHTML.slice(0, 80));
          }
          const sliders = [...document.querySelectorAll('.look-slide input')];
          if (!sliders.length || sliders.some(el => el.offsetWidth < 120)) bad.push('posuvník');
          for (const row of document.querySelectorAll('.look-tabs, .look-left')) {
            if (row.scrollWidth > row.clientWidth + 1 && !row.matches('.more-left, .more-right')) bad.push(row.className);
          }
          const done = rect('.look-panel [data-act=close]');
          if (done.bottom > innerHeight || done.right > innerWidth) bad.push('Hotovo');
          return bad;
        });
        if (errors.length) issues.push({ lang, name, font, errors });
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      await settle();
    }
    if (!before) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 808, deviceScaleFactor: 3, mobile: true });
      await settle();
      for (const sel of ['.look-tabs [data-tab=extras]', '.look-left [data-act=saved]']) {
        // Kliknutí bez automatického posunu, který by jinak provedl Playwright.
        await page.locator(sel).evaluate(el => el.click());
        await settle();
        if (!await page.locator(sel).evaluate(el => {
          const r = el.getBoundingClientRect(), box = el.parentElement.getBoundingClientRect();
          return r.left >= box.left - 1 && r.right <= box.right + 1;
        })) issues.push({ lang, sel });
      }
    }
    await page.close();
  }
} finally { await browser.close(); }
assert.deepEqual(issues, []);
console.log('✓ Editor na telefonu a tabletu v obou jazycích');
