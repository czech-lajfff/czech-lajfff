// Lokální produkční sestavení. Kontrolujeme první vykreslení nabídky před dalším snímkem.
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:4173/');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
url.searchParams.set('title', '1');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  for (const fail of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    if (fail) await page.route('**/world/lod.bin', route => route.fulfill({ status: 404 }));
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('#loading.title-ready')) return;
        const { buildings, world, terrain } = window.game;
        window.firstPanorama = {
          ground: terrain.uniforms.uOverview.value.image.width,
          visible: buildings.lodVisible, done: world.lodDone,
          pending: world.lodPending, failed: world.lodFailed,
        };
        observer.disconnect();
      });
      observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.firstPanorama, null, { timeout: 180_000 });
    const first = await page.evaluate(() => window.firstPanorama);
    console.log({ fail, first });
    if (fail) assert.ok(first.failed, 'Při výpadku přehledu musí nabídka zůstat dostupná');
    else {
      assert.ok(first.ground > 1, 'Místo přehledu města se používá prázdná textura');
      assert.ok(first.visible > 0, 'V prvním záběru nejsou vidět domy');
      assert.ok(first.done && !first.pending, 'Při odkrytí nabídky nebyly hotové všechny bloky');
    }
    await page.close();
  }
} finally { await browser.close(); }
