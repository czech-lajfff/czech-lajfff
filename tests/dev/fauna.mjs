// Veverka v kmeni v Riegrových sadech a únik před psem i autem, bez zásahu do fyziky hráče.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-06-15T05:00:00Z'));
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  const target = toLocal(50.0805, 14.4407);
  await page.evaluate(async ([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 7 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.city.weather.wet = g.city.weather.snowCover = 0;
    g.player.spawn(x + 9, z);
    const y = g.terrain.heightAt(x, z);
    g.rig.update = () => {
      g.camera.position.set(x + 1.08, y + 0.72, z - 0.48);
      g.camera.lookAt(x, y + 0.42, z);
    };
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
    await g.waitSim(1);
  }, target);
  await page.waitForFunction(
    ([x, z]) => window.game.world.missingAround(x, z).missing === 0 && !window.game.terrain.uploading,
    target,
    { timeout: 120000 },
  );
  const scene = await page.evaluate(async () => {
    const g = window.game, sys = g.city.smallAnimals, site = sys.active;
    if (!site || site.kind !== 'squirrel' || !site.trunk || !sys.batch.mesh.visible)
      throw new Error('V Riegrových sadech není veverka na skutečném kmeni');
    const { x, z, y, height, yaw } = site.trunk;
    g.rig.update = () => {
      g.camera.position.set(x + Math.sin(yaw) * 2.2, y + 2.55, z + Math.cos(yaw) * 2.2);
      g.camera.lookAt(x + Math.sin(yaw) * 0.2, y + 1.8, z + Math.cos(yaw) * 0.2);
    };
    await g.waitSim(0.6);
    return { height, squirrelY: sys.tr.position.y };
  });
  if (process.env.SHOT_PATH) {
    mkdirSync(dirname(process.env.SHOT_PATH), { recursive: true });
    await page.screenshot({ path: process.env.SHOT_PATH });
  }
  const result = await page.evaluate(() => {
    const g = window.game, sys = g.city.smallAnimals;
    const r = g.renderer;
    r.render(g.scene, g.camera);
    const { calls, triangles } = r.info.render;
    sys.batch.mesh.visible = false;
    r.render(g.scene, g.camera);
    sys.batch.mesh.visible = true;
    const cost = [calls - r.info.render.calls, triangles - r.info.render.triangles];
    const camera = g.camera.position.clone();
    g.camera.position.set(sys.x, sys.tr.position.y, sys.z + 41);
    sys.update(0.25, g.city.activity, false, [], []);
    const outsideCull = !sys.batch.mesh.visible;
    g.camera.position.copy(camera);
    sys.update(0.25, g.city.activity, false, [], []);
    const activity = g.city.activity;
    const still = sys.tr.position.y;
    const oldPlayer = g.player.pos.clone();
    g.player.pos.set(sys.x, still, sys.z);
    sys.update(1, activity, false, [], []);
    const playerEscape = sys.tr.position.y - still;
    g.player.pos.copy(oldPlayer);
    sys.update(3, activity, false, [], []);
    const dogStart = sys.tr.position.y;
    const dog = { x: sys.x, y: dogStart, z: sys.z };
    sys.update(1, activity, false, [dog], []);
    const dogEscape = sys.tr.position.y - dogStart;
    sys.update(3, activity, false, [], []);
    const carStart = sys.tr.position.y;
    sys.update(1, activity, false, [], [{ x: sys.x, y: carStart, z: sys.z }]);
    const carEscape = sys.tr.position.y - carStart;
    return { cost, outsideCull, playerEscape, dogEscape, carEscape };
  });
  const combined = { ...scene, ...result };
  console.log(combined);
  assert.equal(result.cost[0], 1, 'zvíře sdílí jediný draw call');
  assert.ok(result.cost[1] > 0 && result.cost[1] <= 400, 'low-poly model zůstává pod 400 trojúhelníky');
  assert.ok(result.outsideCull, 'mimo 40 m se veverka ani její dávka nevykresluje');
  assert.ok(scene.height >= 4, 'veverka je na vysokém kmeni');
  assert.ok(result.playerEscape > 0.8, 'veverka šplhá výš před hráčem');
  assert.ok(result.dogEscape > 0.8, 'veverka šplhá před psem výš po kmeni');
  assert.ok(result.carEscape > 0.8, 'veverka šplhá výš před autem');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
