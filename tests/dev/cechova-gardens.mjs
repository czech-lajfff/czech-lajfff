import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const renderOnly = process.argv.includes('--render-only');
const out = process.env.CECHOVA_SHOTS;
const camera = [...toLocal(50.101472, 14.421056), 355, -10, 1.7]; // kamera 09 z auditu IV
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
  console.log(await checkRenderer(page));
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
  }, camera);
  await page.waitForFunction(() => {
    const g = window.game, p = g.camera.position, { missing, total } = g.world.missingAround(p.x, p.z);
    return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
  }, null, { timeout: 60000 * T });
  await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
  const stats = await page.evaluate(async baseline => {
    const g = window.game, info = g.renderer.info.render, mesh = g.furniture.mesh;
    const before = mesh.onBeforeRender, after = mesh.onAfterRender, batch = { calls: 0, tris: 0 };
    let calls = 0, tris = 0, gardens = 0;
    if (!baseline) {
      const { FrontGardenEdges } = await import('/src/world/frontGardenEdges.ts');
      const source = g.furniture.sources.find(s => s instanceof FrontGardenEdges);
      const { x, z } = g.furniture.center;
      source.collect(x, z, 15, ({ verts }) => { gardens += verts / 3; });
    }
    mesh.onBeforeRender = () => { calls = info.calls; tris = info.triangles; };
    mesh.onAfterRender = () => { batch.calls += info.calls - calls; batch.tris += info.triangles - tris; };
    g.renderer.render(g.scene, g.camera);
    mesh.onBeforeRender = before;
    mesh.onAfterRender = after;
    return { calls: info.calls, tris: info.triangles, batch, gardens, fallback: g.multiDrawFallback.active };
  }, baseline);
  console.log('CECHOVA_RENDER', JSON.stringify(stats));
  assert.equal(stats.batch.calls, 1);
  if (!baseline) assert.ok(stats.gardens > 0 && stats.gardens <= 800);
  if (out) {
    mkdirSync(out, { recursive: true });
    await page.screenshot({ path: `${out}/${baseline ? 'main' : 'vysledek'}.jpg`, type: 'jpeg', quality: 91 });
  }

  if (!baseline && !renderOnly) {
    const path = await page.evaluate(async () => {
      const { CECHOVA_ENTRANCES, frontGardenPoint, frontGardenSpans } = await import('/src/world/frontGardenEdges.ts');
      const g = window.game;
      const hit = ([x, z]) => g.collision.resolve(x, z, .35, g.collision.groundAt(x, z).y).hit;
      const blocked = CECHOVA_ENTRANCES.filter(({ at }) => hit(frontGardenPoint(at, -.1)) || hit(frontGardenPoint(at, .1)));
      const walls = frontGardenSpans().filter(({ start, end }) => hit(frontGardenPoint((start + end) / 2, -.12)));
      if (blocked.length) throw Error(`Blokované vstupy: ${blocked.map(e => e.house).join(', ')}`);
      if (walls.length !== frontGardenSpans().length) throw Error('V líci plotu chybí kolize.');
      for (let s = 1557; s <= 1697; s += .5) {
        if (hit(frontGardenPoint(s, -1.7))) throw Error(`Překážka uprostřed chodníku, staničení ${s}`);
      }
      delete g.rig.update;
      g.player.avatar.root.visible = true;
      const { at } = CECHOVA_ENTRANCES.find(e => e.house === 20);
      return [frontGardenPoint(1558, -1.7), frontGardenPoint(at, -1.7), frontGardenPoint(at, 2.4)];
    });
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, path[0]);
    for (const [x, z] of path.slice(1)) {
      await page.evaluate(([x, z]) => {
        const g = window.game, p = g.player.pos;
        g.rig.yaw = Math.atan2(x - p.x, z - p.z);
      }, [x, z]);
      await page.keyboard.down('KeyW');
      try {
        await page.waitForFunction(([x, z]) => {
          const g = window.game, p = g.player.pos;
          g.rig.yaw = Math.atan2(x - p.x, z - p.z);
          return Math.hypot(p.x - x, p.z - z) < .24;
        }, [x, z], { timeout: 45000 * T });
      } finally { await page.keyboard.up('KeyW'); }
    }
    console.log('✓ Volný chodník, deset vstupů a skutečná chůze podél plotu a brankou č. 20.');
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
} finally {
  await browser.close();
}
