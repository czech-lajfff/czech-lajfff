// Část #558: pevné pohledy na tři typy zástavby. GAME_URL vybere main nebo větev.
// Použití: node tests/dev/district-character.mjs [adresář JPG]; PW_GL=mesa pod Xvfb.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather } from '../lib/fixed-scene.mjs';

import { districtViews } from '../lib/district-views.mjs';

const out = process.argv[2] ?? 'test-results/district-character';
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-03-19T13:00:00+01:00'));
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 3, 19);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });

  for (const [id, lat, lon, azimuth, pitch] of districtViews) {
    const [x, z] = toLocal(lat, lon);
    await page.evaluate(({ x, z, azimuth, pitch }) => {
      const g = window.game;
      const yaw = (180 - azimuth) * Math.PI / 180;
      g.player.spawn(x, z, yaw);
      g.player.avatar.root.visible = false;
      g.rig.yaw = yaw;
      g.rig.update = () => {
        const y = g.terrain.heightAt(x, z) + 1.7;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, y + Math.tan(pitch * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
      };
    }, { x, z, azimuth, pitch });
    await page.waitForFunction(([x, z]) => {
      const g = window.game, p = g.camera.position;
      if (p.x !== x || p.z !== z) return false;
      const { missing, total } = g.world.missingAround(p.x, p.z);
      return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
    }, [x, z], { timeout: 60000 * T });
    const settledAt = await page.evaluate(() => window.game.simTime + 2);
    await page.waitForFunction(t => window.game.simTime >= t, settledAt, { timeout: 60000 * T });
    const sample = await page.evaluate(() => {
      const g = window.game;
      // Three.js nuluje info po stínové mapě, jde o hlavní průchod.
      const { calls, triangles } = g.renderer.info.render;
      return { calls, triangles };
    });
    assert.ok(sample.calls > 0 && sample.triangles > 0, id + ' je prázdný');
    await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 87, timeout: 15000 * T });
    console.log(JSON.stringify({ id, ...sample }));
    assert.deepEqual(errors, [], id);
  }
} finally {
  await browser.close();
}
