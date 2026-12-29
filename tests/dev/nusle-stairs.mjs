// Kamera 07 z auditu IV a skutečná chůze od Pod Zvonařkou k Šafaříkově a zpět.
// --baseline pořídí jen srovnání na main, --render-only změří dávku bez opakované chůze.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const renderOnly = baseline || process.argv.includes('--render-only');
const shotDir = process.env.NUSLE_SHOT_DIR;
const view = [...toLocal(50.069056, 14.435917), 345, -12, 1.7];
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
  console.log(describe(browser), await checkRenderer(page));
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  if (await page.locator('#title-modes').isHidden()) await page.click('[aria-controls="title-modes"]');
  await page.click('[data-mode="real-life"]');
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(([x, z, azimuth, pitch, height]) => {
    const g = window.game, yaw = (180 - azimuth) * Math.PI / 180;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
    g.player.spawn(x, z, yaw);
    g.player.avatar.root.visible = false;
    g.rig.yaw = yaw;
    g.rig.update = () => {
      const eyeY = g.terrain.heightAt(x, z) + height;
      g.camera.position.set(x, eyeY, z);
      g.camera.lookAt(x + Math.sin(yaw) * 10, eyeY - Math.tan(pitch * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
    };
  }, view);
  await page.waitForFunction(() => {
    const g = window.game, p = g.camera.position, { missing, total } = g.world.missingAround(p.x, p.z);
    return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy && g.roads.graph;
  }, null, { timeout: 60000 * T });
  await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
  const stats = await page.evaluate(() => {
    const g = window.game;
    const { calls, triangles } = g.renderer.info.render;
    const batches = g.roads.meshes.group.children.filter(m => /^roads:2,[34]$/.test(m.name) &&
      m.visible && g.camera.position.distanceTo(m.geometry.boundingSphere.center) < m.geometry.boundingSphere.radius + 320);
    return { calls, triangles, roadBatches: batches.length, roadTriangles: batches.reduce((n, m) => n + m.geometry.index.count / 3, 0),
      fallback: g.multiDrawFallback.active };
  });
  assert.ok(stats.roadBatches > 0);
  console.log('NUSLE_RENDER', JSON.stringify(stats));
  if (shotDir) {
    mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: shotDir + '/' + (baseline ? 'main' : 'vysledek') + '.jpg', type: 'jpeg', quality: 92 });
  }

  if (!renderOnly) {
    const path = await page.evaluate(async () => {
      const { NUSLE_STAIR_AXIS } = await import('/src/world/nusleStairs.ts');
      const g = window.game;
      delete g.rig.update;
      g.player.avatar.root.visible = true;
      return [[1047.5, 2061.7], ...NUSLE_STAIR_AXIS, [1020.6, 1954.0]];
    });
    const navigable = await page.evaluate(points => {
      const graph = window.game.roads.graph;
      const [x0, z0] = points[0], [x1, z1] = points.at(-1);
      const route = graph.routeXZ(x0, z0, x1, z1, 'foot', 3);
      return route && route.length < 130;
    }, path);
    assert.ok(navigable, 'Přímá pěší trasa po schodech musí zůstat v grafu');

    const walk = async (points, uphill) => {
      const y0 = await page.evaluate(([x, z]) => {
        const g = window.game;
        g.player.spawn(x, z, 0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
        return g.player.pos.y;
      }, points[0]);
      for (const [x, z] of points.slice(1)) {
        await page.evaluate(([x, z]) => {
          const g = window.game, p = g.player.pos;
          g.rig.yaw = Math.atan2(x - p.x, z - p.z);
        }, [x, z]);
        await page.keyboard.down('KeyW');
        try {
          await page.waitForFunction(([x, z]) => {
            const g = window.game, p = g.player.pos;
            g.rig.yaw = Math.atan2(x - p.x, z - p.z);
            return Math.hypot(p.x - x, p.z - z) < .4;
          }, [x, z], { timeout: 28000 * T });
        } finally { await page.keyboard.up('KeyW'); }
      }
      const y1 = await page.evaluate(() => window.game.player.pos.y);
      assert.ok(uphill ? y1 - y0 > 23 : y0 - y1 > 23, 'Nástupy musí spojit celé výškové převýšení');
      console.log(uphill ? 'Výstup' : 'Sestup', y0.toFixed(2), '→', y1.toFixed(2), 'm nad Vltavou');
    };
    await walk(path, true);
    await walk([...path].reverse(), false);
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
