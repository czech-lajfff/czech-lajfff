import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const out = process.env.KOMUNARDU_SHOTS;
const views = [
  ['04', ...toLocal(50.098889, 14.450167), 0, -2],
  ['proti', ...toLocal(50.099053, 14.450196), 183, 3],
];
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  if (await page.locator('#title-modes').isHidden()) await page.click('[aria-controls="title-modes"]');
  await page.click('[data-mode="real-life"]');
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
  });
  for (const [view, ...camera] of views) {
    await page.evaluate(([x, z, azimuth, pitch]) => {
      const g = window.game, yaw = (180 - azimuth) * Math.PI / 180;
      g.player.spawn(x, z, yaw);
      g.player.avatar.root.visible = false;
      g.rig.yaw = yaw;
      g.rig.update = () => {
        const y = g.terrain.heightAt(x, z) + 1.7;
        g.camera.position.set(x, y, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, y - Math.tan(pitch * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
      };
    }, camera);
    await page.waitForFunction(() => {
      const g = window.game, p = g.camera.position, { missing, total } = g.world.missingAround(p.x, p.z);
      return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
    const stats = await page.evaluate(() => {
      const g = window.game, info = g.renderer.info.render;
      const roads = { calls: 0, tris: 0 };
      const hooks = g.roads.meshes.group.children.map(mesh => {
        const before = mesh.onBeforeRender, after = mesh.onAfterRender;
        let calls = 0, tris = 0;
        mesh.onBeforeRender = () => { calls = info.calls; tris = info.triangles; };
        mesh.onAfterRender = () => { roads.calls += info.calls - calls; roads.tris += info.triangles - tris; };
        return () => { mesh.onBeforeRender = before; mesh.onAfterRender = after; };
      });
      g.renderer.render(g.scene, g.camera);
      for (const restore of hooks) restore();
      return { calls: info.calls, tris: info.triangles, roads, fallback: g.multiDrawFallback.active };
    });
    console.log('KOMUNARDU_RENDER', view, JSON.stringify(stats));
    assert.ok(stats.roads.calls > 0);
    if (out) {
      mkdirSync(out, { recursive: true });
      await page.screenshot({ path: `${out}/${view}-${baseline ? 'main' : 'vysledek'}.jpg`, type: 'jpeg', quality: 91 });
    }
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
} finally {
  await browser.close();
}
