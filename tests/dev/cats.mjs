// Skutečný vnitroblok OSM 2318362. Na main spustit s --baseline proti druhému serveru.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const before = process.argv.includes('--baseline'),
  dir = 'test-results/cats';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174').href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.evaluate(async () => {
    const g = window.game,
      x = 37.71863,
      z = 174.06521;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 21.85 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.city.weather.wet = g.city.weather.snowCover = 0;
    g.player.spawn(x + 9, z);
    const y = g.terrain.heightAt(x, z);
    g.rig.update = () => {
      g.camera.position.set(x - 1.22, y + 1.05, z + 0.93);
      g.camera.lookAt(x, y + 0.97, z);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
    await g.waitSim(1);
  });
  await page.waitForFunction(
    () => {
      const g = window.game;
      return g.world.missingAround(38, 174).missing === 0 && !g.terrain.uploading && g.world.lodPending === 0;
    },
    null,
    { timeout: 120000 },
  );
  await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
  await page.screenshot({ path: dir + '/' + (before ? 'main' : 'vysledek') + '.jpg' });
  if (!before) {
    const result = await page.evaluate(async () => {
      const g = window.game,
        a = g.city.smallAnimals,
        mesh = a.batch.mesh;
      if (!a.active?.sill || !mesh.visible) throw Error('Na parapetu není kočka');
      const { x, z, sill } = a.active;
      const r = g.renderer;
      r.render(g.scene, g.camera);
      const { calls, triangles } = r.info.render;
      mesh.visible = false;
      r.render(g.scene, g.camera);
      mesh.visible = true;
      const cost = [calls - r.info.render.calls, triangles - r.info.render.triangles];
      g.player.spawn(x + sill.nz, z - sill.nx);
      await g.waitSim(0.75);
      const moved = Math.hypot(a.x - x, a.z - z),
        drop = sill.y - a.tr.position.y;
      g.time.seconds = 12 * 3600;
      await g.waitSim(0.6);
      return { cost, moved, drop, noon: a.active?.kind === 'cat' };
    });
    console.log(result);
    assert.equal(result.cost[0], 1);
    assert.ok(result.cost[1] > 0 && result.cost[1] < 400);
    assert.ok(result.moved > 1 && result.drop > 0.4);
    assert.equal(result.noon, false);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
