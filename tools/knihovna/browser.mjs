import { launchBrowser } from '../../tests/lib/browser.mjs';
import { webHeaders } from '../cloudflare-package.mjs';
import { readdirSync, statSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { preview as serve } from 'vite';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const root = 'web/vystup', out = 'test-results/knihovna';
const manifest = JSON.parse(readFileSync('web/knihovna/manifest.json'));
const entries = readdirSync(root, { recursive: true }).filter(file => statSync(join(root, file)).isFile());
assert(entries.length < 18000);
for (const path of entries) {
  assert(statSync(join(root, path)).size <= 25 * 1024 ** 2, path);
  if (!path.endsWith('.html') || ['modely-prahy/index.html', 'en/prague-models/index.html'].includes(path)) continue;
  assert.doesNotMatch(readFileSync(join(root, path), 'utf8'), /(?:src|href)=["'][^"']*(?:\/modely\/|three(?:\.module)?\.js|\.glb)/i, path);
}
console.log(entries.length, 'souborů, ostatní stránky bez 3D');
const preview = process.argv.includes('--preview');
const server = await serve({ configFile: false, build: { outDir: root },
  preview: { host: '127.0.0.1', port: 0, headers: webHeaders({}) } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await launchBrowser();
mkdirSync(out, { recursive: true });
try {
  for (const [lang, width] of [['cs', 1366], ['en', 1366], ['cs', 320], ['en', 320], ['cs', 390], ['en', 390]]) {
    const phone = width < 600;
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: preview ? 2 : 1, hasTouch: phone, isMobile: phone });
    const requests = [], errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== origin) errors.push(url.href);
      requests.push(url.pathname);
    });
    const url = origin + (lang === 'cs' ? '/modely-prahy/' : '/en/prague-models/');
    if (!phone) {
      await page.goto(origin + (lang === 'cs' ? '/' : '/en/'));
      assert(!requests.some(r => /\/modely\/|three.*\.js|\.glb$/.test(r)));
    }
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    assert(!requests.some(r => /viewer-|\.glb$/.test(r)));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (!preview) {
      await page.locator('figure img').first().evaluate(img => img.decode());
      assert.equal(await page.locator('.sochy[open]').count(), 0);
      assert(!requests.some(r => r.includes('/charles-')));
      await page.screenshot({ path: out + '/' + lang + width + '-top.png' });
      await page.screenshot({ path: out + '/' + lang + width + '.png', fullPage: true });
    }
    await page.locator('#oblasti select').selectOption('Josefov');
    await page.locator('a[href="#sochy"]').click();
    assert.equal(await page.locator('.sochy[open]:visible').count(), 1);
    await page.evaluate(async () => {
      for (const img of document.querySelectorAll('figure img')) {
        img.loading = 'eager';
        await img.decode();
      }
    });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert(!requests.some(r => /viewer-|\.glb$/.test(r)));
    const filter = page.locator('#oblasti select');
    await filter.selectOption('Josefov');
    assert(await page.locator('article:visible').count() > 0);
    assert.equal(await page.locator('article:visible:not([data-area="Josefov"])').count(), 0);
    await filter.selectOption('');
    assert.equal(await page.locator('article:visible').count(), Object.keys(manifest).length / 2);
    for (const card of await page.locator('[data-model]').all()) {
      const key = await card.getAttribute('data-model');
      if ((phone || lang !== 'cs') && !['oldTownBridge', 'charlesBridge', 'hradKatedrala', 'charles-1346673301'].includes(key)) continue;
      for (const [i, level] of ['near', 'far'].entries()) {
        const button = card.locator('button').nth(i);
        const capture = !preview && !i && key === 'oldTownBridge' && width !== 320;
        const shot = state => page.screenshot({ path: out + '/' + lang + width + '-' + state + '.png' });
        const gate = Promise.withResolvers();
        if (capture) {
          await page.route('**/near.glb', async route => { await gate.promise; await route.continue(); }, { times: 1 });
          await card.evaluate(c => c.scrollIntoView());
        }
        if (phone) await button.tap(); else await button.press('Enter');
        if (capture) {
          await shot('loading');
          gate.resolve();
        }
        await card.locator('canvas').waitFor({ timeout: 30000 });
        assert.equal(await page.locator('canvas').count(), 1);
        await page.waitForTimeout(150);
        if (capture) await shot('open');
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        if (lang === 'cs' && !phone) {
          await card.locator('canvas').blur();
          await card.evaluate(c => c.scrollIntoView({ behavior: 'instant' }));
          const png = await card.locator('figure').screenshot({ path: out + '/' + key + '-' + level + '.png' });
          if (preview && !i) {
            const data = await page.evaluate(async src => {
              const img = new Image();
              img.src = src;
              await img.decode();
              const c = document.createElement('canvas');
              c.width = img.width; c.height = img.height;
              c.getContext('2d').drawImage(img, 0, 0);
              return c.toDataURL('image/webp', 0.94);
            }, 'data:image/png;base64,' + png.toString('base64'));
            writeFileSync(out + '/' + key + '.webp', Buffer.from(data.split(',')[1], 'base64'));
          }
          if (!preview && ['schwarzenberg', 'estatesTheatre', 'fantaStation', 'rudolfinum', 'staronovaSynagogue'].includes(key)) {
            const canvas = card.locator('canvas');
            const view = name => card.locator('figure').screenshot({ path: out + '/' + key + '-' + level + '-' + name + '.png' });
            if (key === 'fantaStation' || key === 'estatesTheatre') await canvas.press('-');
            for (let step = 0; step < 10; step++) await canvas.press('ArrowUp');
            await view('shora');
            await canvas.press('Home');
            if (key === 'schwarzenberg') {
              for (let step = 0; step < 6; step++) await canvas.press('ArrowLeft');
              await view('nadvori');
              await canvas.press('Home');
            }
          }
          await card.locator('canvas').press('ArrowRight');
          assert(!png.equals(await card.locator('figure').screenshot()));
        }
        if (!preview && lang === 'cs') {
          const download = page.waitForEvent('download');
          await card.locator('a[download]').nth(i).click();
          const file = await (await download).path();
          assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), manifest[key + '/' + level + '.glb'].sha256);
        }
      }
    }
    await filter.selectOption('Břevnov');
    assert.equal(await page.locator('canvas').count(), 0);
    await filter.selectOption('');
    assert.deepEqual(errors, []);
    console.log(lang, width, 'OK');
    if (preview) break;
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    requests.length = 0;
    await page.reload();
    await page.locator('article button').first().click();
    await page.waitForFunction(() => document.querySelector('[role=status]').textContent === document.querySelector('[data-model]').dataset.error);
    assert(!requests.some(r => r.endsWith('.glb')), 'Bez WebGL nesmí začít stahování modelu');
    await page.locator('article').first().evaluate(c => c.scrollIntoView());
    await page.screenshot({ path: out + '/' + lang + width + '-fallback.png' });
    assert(await page.locator('figure img').first().isVisible());
    assert.equal(await page.locator('a[download]').count(), Object.keys(manifest).length);
    await page.goto(origin + '/modely/hradKatedrala/LICENSE.txt');
    assert.equal(await page.evaluate(() => document.characterSet), 'UTF-8');
    assert.match(await page.locator('body').innerText(), /Katedrála sv. Víta/);
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
