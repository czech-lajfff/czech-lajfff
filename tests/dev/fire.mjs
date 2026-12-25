// FIRE_REF=1 proti main pořídí stejné dva záběry bez efektu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const ref = !!process.env.FIRE_REF,
  out = process.env.FIRE_OUT ?? 'test-results/fire';
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
try {
  const page = await b.newPage({ viewport: { width: 960, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('fire', '-8,8');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await checkRenderer(page);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.player.spawn(-8, 24, Math.PI);
    g.player.avatar.root.visible = false;
    g.rig.update = () => {
      const y = g.terrain.heightAt(-8, 8);
      g.camera.position.set(-8, y + 3, 28);
      g.camera.lookAt(-8, y + 6, 8);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
  });
  for (const [label, hour] of [
    ['den', 13],
    ['noc', 23],
  ]) {
    await page.evaluate(async (h) => {
      const g = window.game;
      g.time.seconds = h * 3600;
      await g.waitSim(1.5);
    }, hour);
    await page.screenshot({ path: `${out}/${ref ? 'main' : 'vlastni'}-${label}.jpg` });
  }
  if (!ref) {
    const delta = await page.evaluate(() => {
      const g = window.game,
        f = g.fires,
        r = g.renderer;
      if (f.intensity !== 1) throw Error('Nenastartoval oheň z URL');
      const count = () => {
        r.info.reset();
        r.render(g.scene, g.camera);
        return [r.info.render.calls, r.info.render.triangles];
      };
      const active = count();
      f.stop();
      const idle = count();
      f.start(-8, 8, 1);
      return active.map((v, i) => v - idle[i]);
    });
    assert.deepEqual(delta, [1, 288]);
    await page.evaluate(async () => {
      const g = window.game,
        w = g.city.weather;
      Object.defineProperty(w, 'windSpeed', { get: () => 10 });
      Object.defineProperty(w, 'gustSpeed', { get: () => 13 });
      g.time.seconds = 13 * 3600;
      await g.waitSim(0.8);
      if (g.fires.fire.u.wind.value.length() < 7) throw Error('Chybí snos kouře');
      const y = g.terrain.heightAt(-8, 8);
      g.fires.aim({ x: -14, y: y + 1.6, z: 12 }, { x: -20, y, z: 8 });
      await g.waitSim(1);
      g.fires.aim({ x: -14, y: y + 1.6, z: 12 }, { x: -8, y, z: 8 });
      await g.waitSim(0.05);
      if (g.fires.intensity !== 1) throw Error('Nový cíl zasažen před doletem vody');
      await g.waitSim(0.7);
    });
    await page.screenshot({ path: `${out}/voda.jpg` });
    await page.evaluate(async () => {
      const g = window.game;
      await g.waitSim(2);
      if (g.fires.intensity !== 0 || g.fires.light) throw Error('Oheň nezhasl');
      g.fires.release();
      if (!g.fires.spray.mesh.visible) throw Error('Chybí mokrá skvrna');
    });
    await page.screenshot({ path: `${out}/mokro.jpg` });
    console.log('Oheň +1 draw call / +288 trojúhelníků; vítr, hašení a mokrá stopa ověřeny.');
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
