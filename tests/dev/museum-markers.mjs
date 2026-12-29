// Jediná venkovní geometrie dotčená katalogem jsou dávky vstupů. Změř je na stejném
// snímku s nimi a bez nich; pohyb davu mezi běhy tak neovlivní rozdíl.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 31); g.time.seconds = 23.5 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
  });
  for (const [site, lat, lon] of [['náměstí', 50.08745, 14.42095], ['most', 50.08648, 14.41135]]) {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0); g.rig.yaw = 0; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    }, toLocal(lat, lon));
    await page.waitForFunction(() => {
      const g = window.game, w = g.world, p = g.player.pos;
      return w.isAreaLoaded(p.x, p.z, 600) && !w.pendingApply && !w.lodPending && g.attractions.newYear.crowdsBuilt;
    }, null, { timeout: 180000 });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    const delta = await page.evaluate(() => {
      const g = window.game, meshes = [g.places.doorMarkers.mesh, g.attractions.doorMarkers.mesh];
      const render = () => { g.renderer.render(g.scene, g.camera); return { ...g.renderer.info.render }; };
      const visible = meshes.map(m => m.visible), on = render();
      meshes.forEach(m => { m.visible = false; });
      const off = render();
      meshes.forEach((m, i) => { m.visible = visible[i]; });
      return [on.calls - off.calls, on.triangles - off.triangles];
    });
    console.log(site, delta);
    assert.deepEqual(delta, [0, 0], site + ": silvestrovská scéna bez příspěvku dveřních značek");
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
