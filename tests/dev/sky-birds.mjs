// Červnový podvečer nad Staroměstským náměstím. --baseline pouze pořídí stejný pohled na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
const baseline = process.argv.includes('--baseline'), out = process.env.SHOT_DIR ?? 'test-results/sky-birds';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T17:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 19 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true); g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.player.spawn(0, 0);
    const y = g.terrain.heightAt(0,0);
    g.rig.update = () => {
      g.camera.position.set(-14, y + 34, 3);
      g.camera.lookAt(12, y + 37, -5);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => e.style.visibility = 'hidden');
    await g.waitSim(1);
  });
  await page.waitForFunction(() => window.game.world.missingAround(0, 0).missing === 0, null, { timeout: 120000 });
  await page.screenshot({path: out + (baseline ? '/main.jpg' : '/cerven.jpg')});
  if (!baseline) {
    const result = await page.evaluate(async () => {
      const g = window.game, mesh = g.city.skyBirds.mesh, r = g.renderer, gl = r.getContext();
      const summer = g.city.skyBirds.birds, instances = mesh.count;
      function frame(visible) {
        mesh.visible = visible; r.render(g.scene,g.camera);
        const pixels = new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);
        gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return { calls:r.info.render.calls, triangles:r.info.render.triangles, pixels };
      }
      const on = frame(true), off = frame(false);
      let changed = 0;
      for(let i=0;i<on.pixels.length;i+=4) if (Math.abs(on.pixels[i]-off.pixels[i])>15) changed++;
      g.time.setDate(2026,1,15); g.time.seconds = 12*3600; await g.waitSim(.8);
      const winter = g.city.skyBirds.birds;
      g.time.seconds = 0; await g.waitSim(.8);
      return {summer,instances,winter,night:mesh.count,changed,draw:on.calls-off.calls,tris:on.triangles-off.triangles};
    });
    console.log(result);
    assert.ok(result.summer >= 3 && result.winter < result.summer);
    assert.equal(result.night,0);
    assert.ok(result.changed >= 5, 'Viditelná silueta proti obloze');
    assert.equal(result.draw,1);
    assert.equal(result.tris,result.instances*2);
    const passage = await page.evaluate(async ([x,z]) => {
      const g = window.game, sys = g.city.skyBirds, y = g.terrain.heightAt(x,z)+40;
      g.player.spawn(x,z);
      g.time.seconds = 15.75*3600;
      g.rig.update = () => g.camera.position.set(x,y,z);
      await g.waitSim(1);
      const n = sys.birds, matrix = sys.mesh.instanceMatrix.array;
      // Kladné lokální Z je předek siluety; v Praze je sever záporné světové Z.
      const towardsKralupy = matrix[8] < 0 && matrix[10] < 0 && Math.abs(matrix[8]) < Math.abs(matrix[10]);
      g.rig.update = () => g.camera.position.set(x,y+300,z); await g.waitSim(.2);
      return {n,towardsKralupy,above:sys.mesh.visible};
    }, toLocal(50.1038,14.3961));
    console.log(passage);
    assert.ok(passage.n > 0 && passage.towardsKralupy);
    assert.equal(passage.above,false);
    const hover = await page.evaluate(async ([x,z]) => {
      const g = window.game, sys = g.city.skyBirds;
      g.time.seconds = 12*3600; g.city.weather.force('clear',48,true);
      g.player.spawn(x,z);
      g.rig.update = () => g.camera.position.set(x,g.terrain.heightAt(x,z)+22,z);
      await g.waitSim(1);
      const old = sys.mesh.instanceMatrix.array.slice(12,15);
      await g.waitSim(1);
      const m = sys.mesh.instanceMatrix.array;
      return {birds: sys.birds, drift: Math.hypot(m[12]-old[0],m[14]-old[2])};
    }, toLocal(50.0806,14.4388));
    assert.equal(hover.birds,1);
    assert.ok(hover.drift > 0 && hover.drift < 1, 'Poštolka zůstává téměř na místě');

  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
