// Stejná kamera a stejný den pro snímky obou verzí. --reference běží proti main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { launchBrowser, checkRenderer, engine } from '../lib/browser.mjs';
const ref = process.argv.includes('--reference'), touch = process.env.PHOTO_TOUCH === '1';
const out = 'test-results/photo2';
mkdirSync(out, {recursive:true});
const browser = await launchBrowser();
try {
  const page = await browser.newPage({viewport:{width:960,height:600}, hasTouch:touch, locale:'cs-CZ'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { Date.now = () => Date.UTC(2026,5,15,11); });
  await page.goto(process.env.GAME_URL || 'http://localhost:5174');
  await startGame(page, { buttonTimeout:180000 });
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.city.weather.force('clear',100);
    g.rig.yaw = g.player.avatar.root.rotation.y + Math.PI;
    g.rig.pitch = .05; g.rig.distance = g.rig.targetDistance = 3;
    await g.waitSim(1);
  });
  // Před aktualizací existoval jen náhled; upgrade ho nesmí smazat.
  if (!ref) await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('prague-life-photo-album', 1);
    req.onupgradeneeded = () => {
      const photos = req.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
      photos.add({ image: document.createElement('canvas').toDataURL('image/jpeg') });
    };
    req.onsuccess = () => { req.result.close(); resolve(); };
    req.onerror = () => reject(req.error);
  }));
  const press = async selector => touch ? page.locator(selector).tap() : page.locator(selector).click();
  if (touch) { await press('[data-touch=pause]'); await press('[data-act=photo]'); }
  else await page.keyboard.press('o');
  const armAngle = () => page.evaluate(() => window.game.player.avatar.bones[6].rotation.x);
  const rest = await armAngle();
  await page.locator('#studio-pose').selectOption(ref ? 'original' : 'selfie');
  if (!ref) assert.notEqual(await armAngle(), rest);
  const save = page.waitForEvent('download');
  if (!ref) await page.locator('#studio-scale').selectOption('2');
  await press('#studio-save');
  const file = await (await save).path(), png = readFileSync(file);
  const factor = ref ? 1 : 2;
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)], [960*factor,600*factor]);
  if (!touch && engine === 'chromium') await page.screenshot({path:out + (ref ? '/main.jpg' : '/branch.jpg')});
  if (!ref) {
    await press('#studio-close');
    if (touch) await press('#pause [data-act="resume"]');
    if (touch) await press('[data-touch=phone]'); else await page.keyboard.press('p');
    await press('[data-a="photo-album"]');
    const album = page.locator('#phone-photo-album');
    await album.locator('img').nth(1).waitFor();
    const share = '#phone-photo-album .row:first-child [data-download]';
    const again = page.waitForEvent('download');
    await press(share);
    assert.deepEqual(readFileSync(await (await again).path()), png);
    await press('#phone-photo-album .row:first-child button:not([data-download])');
    await album.locator('img').nth(1).waitFor({state:'detached'});
    const legacy = page.waitForEvent('download');
    await press(share);
    assert.match((await legacy).suggestedFilename(), /[.]jpg$/);
    // Odmítnutí úložiště nesmí vyřadit telefon ani herní save.
    await press('#phone [data-a=home]');
    await page.evaluate(() => {
      indexedDB.open = () => { throw new DOMException('Denied', 'SecurityError'); };
    });
    await press('[data-a="photo-album"]');
    await page.waitForFunction(() => document.querySelector('#phone-photo-album')?.textContent === 'Fotoalbum není dostupné. Povol úložiště v prohlížeči a zkontroluj volné místo.');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
