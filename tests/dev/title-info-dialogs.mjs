import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/title-info-dialogs';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ allowContextLoss: true });

try {
  for (const lang of ['cs', 'en']) {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 }, reducedMotion: 'reduce' });
    const url = gameUrl({ title: true });
    url.searchParams.set('lang', lang);
    url.searchParams.set('quality', 'low');
    // Simuluje uživatele, který rozbalil zdroje dřív, než je hra připravena.
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      document.querySelector('.loading-sources details').open = true;
    }, { once: true }));
    await page.goto(url.href);
    await checkRenderer(page);
    const more = page.locator('[aria-controls="title-more-actions"]');
    const credits = page.locator('#title-credits');
    const creditsButton = page.locator('[aria-controls="title-credits"]');
    const focused = locator => locator.evaluate(el => document.activeElement === el);
    await credits.waitFor({ timeout: 240_000 * T });
    assert.equal(await more.getAttribute('aria-expanded'), 'true');
    assert.equal(await focused(credits.locator('header button')), true);
    await page.keyboard.press('Escape');
    await credits.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-controls') === 'title-credits');

    for (const [width, height, zoom] of [[900, 600, 100], [390, 844, 100], [320, 640, 200]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(async zoom => {
        document.documentElement.style.fontSize = zoom + '%';
        await document.fonts.ready;
      }, zoom);
      for (const id of ['title-credits', 'title-help']) {
        const opener = id === 'title-credits' ? creditsButton : page.locator('[aria-controls="title-help"]');
        const dialog = page.locator('#' + id);
        await opener.scrollIntoViewIfNeeded();
        await opener.focus();
        const deck = page.locator('#title-modes');
        const before = await deck.boundingBox();
        await page.keyboard.press('Enter');
        await dialog.waitFor();
        const close = dialog.locator('header button');
        assert.equal(await close.innerText(), lang === 'cs' ? 'Zavřít' : 'Close');
        assert.equal(await focused(close), true);
        assert.deepEqual(await deck.boundingBox(), before);
        const metrics = await dialog.evaluate(dialog => {
          const body = dialog.querySelector('.title-info-body');
          const rect = dialog.getBoundingClientRect();
          const style = getComputedStyle(dialog);
          const luminance = color => {
            const values = color.match(/[\d.]+/g).map(Number);
            return [0.2126, 0.7152, 0.0722].reduce((result, weight, i) => {
              const c = values[i] / 255;
              return result + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
            }, 0);
          };
          const contrast = [...dialog.querySelectorAll('*')].filter(el => el.checkVisibility()
            && [...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
            .map(el => {
              const css = getComputedStyle(el);
              const foreground = luminance(css.color);
              const background = luminance(css.backgroundColor === 'rgba(0, 0, 0, 0)' ? style.backgroundColor : css.backgroundColor);
              return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
            });
          return {
            fits: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
            opaque: style.backgroundColor.startsWith('rgb('),
            scrollHeight: body.scrollHeight, clientHeight: body.clientHeight,
            scrollWidth: body.scrollWidth, clientWidth: body.clientWidth,
            minContrast: Math.min(...contrast), measured: contrast.length,
          };
        });
        assert.ok(metrics.fits && metrics.opaque, JSON.stringify(metrics));
        assert.ok(metrics.scrollWidth <= metrics.clientWidth + 1, JSON.stringify(metrics));
        assert.ok(metrics.measured > 0 && metrics.minContrast >= 4.5, JSON.stringify(metrics));
        if (id === 'title-credits' && zoom === 200) assert.ok(metrics.scrollHeight > metrics.clientHeight);
        if (metrics.scrollHeight > metrics.clientHeight) {
          const moved = await dialog.locator('.title-info-body').evaluate(body => {
            body.scrollTop = body.scrollHeight;
            const moved = body.scrollTop > 0;
            body.scrollTop = 0;
            return moved;
          });
          assert.equal(moved, true);
          assert.equal(await close.isVisible(), true);
          assert.deepEqual(await deck.boundingBox(), before);
        }
        await page.screenshot({ path: join(out, `${lang}-${width}x${height}-${zoom}-${id}.png`) });
        if (id === 'title-credits') await close.click();
        else await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(id => document.activeElement?.getAttribute('aria-controls') === id, id);
        assert.deepEqual(await deck.boundingBox(), before);
        console.log(lang, width, height, zoom, id, metrics);
      }
    }
    if (lang === 'en') {
      await page.locator('[aria-controls="title-help"]').click();
      await page.locator('#title-help[open]').waitFor();
      await page.evaluate(() => window.game.renderer.forceContextLoss());
      await page.locator('#crash-reload').waitFor();
      assert.equal(await page.locator('dialog.title-info-dialog[open]').count(), 0);
      assert.equal(await focused(page.locator('#crash-reload')), true);
      console.log('Výpadek WebGL zavře dialog a předá fokus obnově.');
    }
    await page.close();
  }
} finally {
  await browser.close();
}
