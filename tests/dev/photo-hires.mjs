// Na main stačí --reference: shodná kamera, jasno, 15. června ve 13.00.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { checkRenderer, engine, launchBrowser } from '../lib/browser.mjs';
const ref = process.argv.includes('--reference');
const browser = await launchBrowser({ firefoxUserPrefs: { 'ui.primaryPointerCapabilities': 1 } });
try {
  const page = await browser.newPage({ hasTouch: true, viewport: {width: 801, height: 481}, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Playwright ve Firefoxu emuluje ťuknutí, ale počet dotykových bodů ponechá na nule.
  if (engine === 'firefox') await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
  await page.addInitScript(() => { Date.now = () => Date.UTC(2026,5,15,11); });
  await page.goto(process.env.GAME_URL || 'http://localhost:5174');
  await startGame(page, { input: 'touch', buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.city.weather.force('clear',100);
    g.rig.yaw = Math.PI/2; g.rig.pitch = .08; g.rig.distance = g.rig.targetDistance = 5;
    await g.waitSim(1);
  });
  await page.locator('[data-touch=pause]').tap();
  await page.locator('[data-act=photo]').tap();
  await page.locator('#studio-pose').scrollIntoViewIfNeeded();
  if (!ref) await page.locator('[data-pose=wave]').tap();
  else await page.locator('#studio-pose').selectOption('wave');
  if (engine === 'chromium') {
    mkdirSync('test-results/photo-hires',{recursive:true});
    await page.screenshot({path:'test-results/photo-hires/'+(ref?'main':'branch')+'.jpg'});
  }
  if (!ref) {
    assert.equal(await page.locator('[data-pose=wave]').getAttribute('aria-pressed'),'true');
    if (engine === 'chromium') {
      const cam = () => page.evaluate(() => {
        const c = window.game.photoMode.camera;
        return [c.rotation.y,c.fov];
      });
      const session = await page.context().newCDPSession(page);
      const touch = (type, ...xs) => session.send('Input.dispatchTouchEvent', {
        type, touchPoints: xs.map((x,id) => ({x,y:180,id:id+1})),
      });
      const [yaw,fov] = await cam();
      await touch('touchStart',80); await touch('touchMove',110);
      assert.notEqual((await cam())[0],yaw);
      await touch('touchStart',110,170); await touch('touchMove',110,220);
      assert.ok((await cam())[1] < fov);
      await touch('touchEnd');
    }
    await page.evaluate(() => {
      const renderer = window.game.renderer;
      renderer.setPixelRatio(.75);
      // Rozměry PNG samotné by prošly i při pouhém zvětšení náhledu.
      const render = renderer.render.bind(renderer);
      window.photoOffsets = [];
      renderer.render = (scene, camera) => {
        if (camera.view?.enabled) window.photoOffsets.push([camera.view.offsetX,camera.view.offsetY]);
        render(scene,camera);
      };
    });
    for (const scale of [2,4]) {
      await page.locator('#studio-scale').selectOption(String(scale));
      await page.evaluate(() => { window.photoOffsets.length = 0; });
      const dl = page.waitForEvent('download', {timeout: 120000});
      await page.locator('#studio-save').tap();
      const png = readFileSync(await (await dl).path());
      assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[801*scale,481*scale]);
      const { offsets, tw, th } = await page.evaluate(() => {
        const gl = window.game.renderer.getContext();
        return { offsets: window.photoOffsets, tw: gl.drawingBufferWidth, th: gl.drawingBufferHeight };
      });
      const expected = [];
      for (let y=0; y<481*scale; y+=th) for (let x=0; x<801*scale; x+=tw) expected.push([x,y]);
      assert.deepEqual(offsets,expected);
    }
    await page.locator('#studio-close').tap();
  }
  assert.deepEqual(errors,[]);
  console.log('✓ Fotorežim bez chyb v konzoli.');
} finally { await browser.close(); }
