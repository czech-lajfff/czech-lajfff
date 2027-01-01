// Proti sestavení přes GAME_URL, bez odesílání hlášení a bez návštěv externích webů.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, gameUrl, checkRenderer } from '../lib/browser.mjs';

const out = 'test-results/public-alpha';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const url = gameUrl({ title: true });
const repo = 'https://github.com/czech-lajfff/czech-lajfff';
try {
  for (const lang of ['cs', 'en']) {
    url.searchParams.set('lang', lang);
    const unsupported = await browser.newPage();
    await unsupported.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type === 'webgl2' ? null : get.call(this, type, ...args);
      };
    });
    await unsupported.goto(url.href);
    await unsupported.waitForSelector('#browser-support[data-state="unsupported"]');
    assert.match(await unsupported.innerText('#browser-support'), lang === 'cs' ? /akceleraci/ : /acceleration/);
    await unsupported.close();

    for (const [width, height] of [[1280, 720], [390, 844], [844, 390]]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 1000, isMobile: width < 1000 });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(url.href);
      await page.waitForSelector('.title-ready #start-btn', { timeout: 180000 });
      await checkRenderer(page);
      const name = out + '/' + lang + '-' + width;
      assert.ok(await page.locator('#start-btn').evaluate(b => {
        const r = b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }));
      await page.screenshot({ path: name + '-title.png' });
      await page.locator('[aria-controls="title-more-actions"]').click();
      const links = page.locator(width <= 640 ? '#title-more-actions' : 'footer');
      const release = links.locator(width <= 640 ? 'span.title-mobile-meta' : '.title-footer-meta');
      assert.ok((await release.innerText()).startsWith(lang === 'cs' ? 'Raná alfa' : 'Early alpha'));
      await links.locator(`a[href="${repo}"]`).waitFor();
      await links.locator('a[href="https://czech-lajfff.rhiz3k.dev/"]').waitFor();
      assert.equal(await page.getAttribute('.title-report', 'href'), repo + '/issues/new?template=1-chyba.yml');
      await page.click('#title-privacy');
      const body = await page.innerText('dialog[open]');
      assert.match(body, /Open-Meteo/);
      assert.match(body, /Cloudflare, Inc\./);
      assert.doesNotMatch(body, /\[|\]|koncept|draft/i);
      await page.screenshot({ path: name + '-privacy.png' });
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog[open]', { state: 'hidden' });
      await page.click('[aria-controls="title-credits"]');
      for (const file of ['data/LICENSE-DATA.md', 'THIRD_PARTY_LICENSES.md']) {
        const href = await page.getAttribute('#title-credits a[href$="' + file + '"]', 'href');
        const res = await page.request.get(new URL(href, url).href);
        assert.equal(res.status(), 200);
        const md = await res.text();
        assert.match(md, /^# Licence/);
        if (file === 'data/LICENSE-DATA.md') {
          const docs = md.match(/https:\/\/github\.com\/[^)\s]+\/blob\/main\/docs\/[^)\s]+/g);
          assert.ok(docs?.length);
          for (const link of docs) assert.ok(link.startsWith(repo + '/blob/main/docs/'), link);
        }
      }
      assert.match(await page.textContent('#bigmap-attribution'), /OpenStreetMap/);
      assert.deepEqual(errors, []);
      await page.close();
      console.log(name, 'OK');
    }
  }
} finally { await browser.close(); }
