// Stejná kamera a skutečné hodiny (podstrčené poledne) i pro srovnávací snímek main: --reference.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const browser = await launchBrowser();
const touch = process.argv.includes('--touch');
const out = 'test-results/photo-mode';
mkdirSync(out, { recursive: true });
try {
  const page = await browser.newPage({ hasTouch: touch, viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { Date.now = () => Date.UTC(2026, 5, 15, 11) + (window.skew || 0); });
  await page.goto(new URL('?quality=medium', process.env.GAME_URL || 'http://localhost:5174').href);
  await startGame(page, { buttonTimeout: 180000 });
  await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('clear', 100);
    g.rig.yaw = Math.PI/2; g.rig.pitch = .08; g.rig.distance = g.rig.targetDistance = 5;
    return g.waitSim(1);
  });
  if (process.argv.includes('--reference')) {
    await page.screenshot({ path: out+'/main.jpg' });
  } else {
    if (touch) {
      await page.locator('[data-touch=pause]').tap();
      await page.locator('[data-act=photo]').tap();
      await page.locator('#studio-panel').tap();
      const direction = page.locator('.studio-pad [data-code=KeyW]');
      const box = await direction.boundingBox();
      const session = await page.context().newCDPSession(page);
      const start = await page.evaluate(() => window.game.photoMode.camera.position.toArray());
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x:box.x+10,y:box.y+10}] });
      await page.waitForFunction(([x,y,z]) => window.game.photoMode.camera.position.distanceTo({x,y,z}) > .3, start);
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.locator('#studio-panel').tap();
    } else await page.keyboard.press('o');
    await page.locator('#photo-mode').waitFor();
    const snapshot = () => page.evaluate(() => {
      const g = window.game;
      return { sim: g.simTime, pos: g.player.pos.toArray(), camera: g.photoMode.camera.position.toArray() };
    });
    const before = await snapshot();
    await page.locator('#studio-frame').check();
    await page.locator('#studio-filter').selectOption('2');
    const arm = () => page.evaluate(() => window.game.player.avatar.bones[6].rotation.z);
    const rest = await arm();
    await page.locator('#studio-pose').selectOption('wave');
    assert.notEqual(await arm(), rest);
    if (!touch) await page.screenshot({ path: out+'/studio.jpg' });
    await page.locator('#studio-pose').selectOption('original');
    assert.equal(await arm(), rest);
    await page.keyboard.down('w');
    await page.waitForFunction(p => window.game.photoMode.camera.position.distanceTo({x:p[0],y:p[1],z:p[2]}) > .2, before.camera);
    await page.keyboard.up('w');
    const after = await snapshot();
    assert.equal(after.sim, before.sim);
    assert.deepEqual(after.pos, before.pos);
    await page.locator('#studio-fov').fill('45');
    await page.locator('#studio-roll').fill('10');
    assert.equal(await page.evaluate(() => window.game.photoMode.camera.fov), 45);
    await page.locator('#studio-time').fill('120');
    await page.locator('#studio-weather').selectOption('rain');
    await page.waitForFunction(() => window.game.city.weather.group.children[0].visible && window.game.sky.night > .5);
    const dl = page.waitForEvent('download');
    await page.locator('#studio-save').click();
    const png = readFileSync(await (await dl).path());
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 1280);
    assert.equal(png.readUInt32BE(20), 720);
    // Nestačí přípona: v PNG musí být i bílý okraj a fotografický obsah uvnitř.
    const pixels = await page.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return [[1,1], [img.width/2,img.height/2]].map(([x,y]) => [...ctx.getImageData(x,y,1,1).data]);
    }, png.toString('base64'));
    assert.deepEqual(pixels[0], [255,255,255,255]);
    assert.notDeepEqual(pixels[1], pixels[0]);
    assert.equal(pixels[1][3], 255);
    await page.locator('#studio-scale').selectOption('2');
    const largeDownload = page.waitForEvent('download');
    await page.locator('#studio-save').click();
    const large = readFileSync(await (await largeDownload).path());
    assert.deepEqual([large.readUInt32BE(16), large.readUInt32BE(20)], [2560, 1440]);
    await page.evaluate(() => { window.skew = 3600000; });
    await page.keyboard.press('Escape');
    await page.waitForFunction((checkGameState) => {
      const g = window.game;
      return !g.photoMode.active && g.time.live && (!checkGameState || (g.time.hour === 14 && g.city.weather.type === 'clear' && !g.city.weather.group.children[0].visible));
    }, !touch);
    if (!touch) await page.keyboard.press('Escape');
    await page.locator('[data-act=photo]').click();
    await page.locator('#studio-close').click();
    await page.locator('#pause [data-act="resume"]').click();
    await page.waitForFunction(() => {
      const g = window.game;
      return g.time.live && g.time.hour === 14 && g.city.weather.type === 'clear' && !g.city.weather.group.children[0].visible;
    });
    await page.keyboard.press('p');
    await page.locator('[data-a="photo-album"]').click();
    const album = page.locator('#phone-photo-album');
    await album.locator('img').nth(1).waitFor();
    assert.equal(await album.locator('img').first().evaluate(async img => { await img.decode(); return img.naturalWidth; }), 320);
    await album.locator('button').first().click();
    await album.locator('img').nth(1).waitFor({ state: 'detached' });
    await page.locator('#phone [data-a=home]').click();
    await page.locator('[data-a="photo-album"]').click();
    await album.locator('img').waitFor();
    assert.equal(await album.locator('img').count(), 1);
    // I se sníženým rozlišením herního bufferu má 4× výstup skutečné rozměry okna × 4.
    await page.keyboard.press('p');
    await page.waitForFunction(() => !window.game.phone.open);
    await page.setViewportSize({ width: 640, height: 360 });
    await page.evaluate(() => window.game.renderer.setPixelRatio(.75));
    await page.keyboard.press('o');
    await page.locator('#studio-scale').selectOption('4');
    const maxDownload = page.waitForEvent('download');
    await page.locator('#studio-save').click();
    const max = readFileSync(await (await maxDownload).path());
    assert.deepEqual([max.readUInt32BE(16), max.readUInt32BE(20)], [2560, 1440]);
    await page.keyboard.press('o');
    await page.waitForFunction(() => !window.game.photoMode.active);
  }
  assert.deepEqual(errors, []);
  console.log('✓ Bez chyb v konzoli.');
} finally { await browser.close(); }
