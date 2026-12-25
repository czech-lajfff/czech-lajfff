// Jediný pevný pohled na veverku v Riegrových sadech, navíc skutečná červnová a lednová dávka u vody.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
const main = process.argv.includes('--baseline'),
  dir = process.env.SHOT_DIR ?? 'test-results/park-fauna';
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.clock.setFixedTime(new Date('2026-06-15T16:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  const pos = toLocal(50.0805, 14.4407);
  await page.evaluate(async ([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 18 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.city.weather.wet = g.city.weather.snowCover = 0;
    g.player.spawn(x + 9, z);
    const y = g.terrain.heightAt(x, z);
    g.rig.update = () => {
      g.camera.position.set(x + 1.08, y + 0.52, z - 0.48);
      g.camera.lookAt(x, y + 0.24, z);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
    await g.waitSim(1);
  }, pos);
  await page.waitForFunction(
    ([x, z]) =>
      window.game.world.missingAround(x, z).missing === 0 &&
      !window.game.terrain.uploading &&
      window.game.world.lodPending === 0,
    pos,
    { timeout: 120000 },
  );
  await page.evaluate(async () => {
    const g = window.game;
    const site = g.city.smallAnimals.active;
    if (site?.kind === 'squirrel' && site.trunk) {
      const { x, z, y, yaw } = site.trunk;
      g.rig.update = () => {
        g.camera.position.set(x + Math.sin(yaw) * 2.2, y + 2.55, z + Math.cos(yaw) * 2.2);
        g.camera.lookAt(x + Math.sin(yaw) * 0.2, y + 1.8, z + Math.cos(yaw) * 0.2);
      };
    }
    await g.waitSim(1);
  });
  await page.screenshot({ path: dir + '/' + (main ? 'main' : 'vysledek') + '.jpg' });
  if (!main) {
    const result = await page.evaluate(async ([x, z]) => {
      const g = window.game,
        sys = g.city.smallAnimals,
        summer = sys.active?.kind;
      // Stejný snímek s dávkou a bez ní: bez šumu z pohybu chodců, dopravy a streamování.
      function cost(mesh) {
        const r = g.renderer;
        r.render(g.scene, g.camera);
        const { calls, triangles, points } = r.info.render;
        mesh.visible = false;
        r.render(g.scene, g.camera);
        mesh.visible = true;
        return [calls - r.info.render.calls, triangles - r.info.render.triangles, points - r.info.render.points];
      }
      const mammal = cost(sys.batch.mesh);
      g.player.spawn(x, z);
      await g.waitSim(0.8);
      const flee = Math.hypot(sys.x - x, sys.z - z);
      const water = g.terrain;
      let shore;
      for (let x = -1100; x < -500 && !shore; x += 10)
        for (let z = 200; z < 480; z += 10)
          if (water.isWater(x, z) && !water.isWater(x + 10, z)) {
            shore = { x, z };
            break;
          }
      const p = shore;
      g.player.spawn(p.x + 10, p.z);
      g.rig.update = () => g.camera.position.set(p.x, water.waterLevelAt(p.x, p.z) + 2, p.z);
      g.time.seconds = 21.4 * 3600;
      // Výslovně teplý a klidný večer, nikoli náhodná teplota generátoru.
      g.city.weather.climateTemp = () => 22;
      g.city.weather.force('clear', 48, true);
      await g.waitSim(1);
      const insects = g.city.insects.mesh,
        evening = insects.visible ? insects.geometry.drawRange.count : 0;
      const swarm = cost(insects);
      g.time.setDate(2026, 1, 15);
      g.time.seconds = 12 * 3600;
      await g.waitSim(0.65);
      return { summer, flee, evening, mammal, swarm, winter: insects.visible };
    }, pos);
    console.log(result);
    assert.equal(result.summer, 'squirrel');
    assert.ok(result.flee > 1);
    assert.ok(result.evening > 0);
    assert.equal(result.mammal[0], 1);
    assert.ok(result.mammal[1] > 0 && result.mammal[1] <= 400);
    assert.deepEqual(result.swarm, [1, 0, result.evening]);
    assert.equal(result.winter, false);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
