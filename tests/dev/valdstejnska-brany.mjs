// Po sezónní změně za běhu musí zmizet jak mříže, tak kolize průchodů.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  const origin = toLocal(50.090, 14.405);
  await page.evaluate(([x, z]) => window.game.player.spawn(x + 205, z - 8, 0), origin);
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return !g.world.missingAround(p.x, p.z).missing; }, null, { timeout: 180000 });
  for (const [month, hour, closed] of [[6, 13, false], [6, 19, true], [12, 13, true], [6, 13, false]]) {
    const state = await page.evaluate(async ([origin, month, hour]) => {
      const g = window.game;
      g.time.setDate(2026, month, 15); g.time.seconds = 3600 * hour;
      await g.waitSim(.2);
      const collision = [[74, -16.4], [208.05, -9.15], [291.75, -72.9]].map(([lx, lz]) => {
        const x = origin[0] + lx, z = origin[1] + lz;
        return g.collision.resolve(x + .04, z + .04, .32, g.terrain.heightAt(x, z)).hit;
      });
      return [g.scene.getObjectByName('valdstejnska-brany').visible, ...collision];
    }, [origin, month, hour]);
    console.log(month, hour, state);
    assert.deepEqual(state, Array(4).fill(closed));
  }
  // Stejný snímek dvakrát, bez pohybu chodců mezi odečty. Kontrola přírůstku
  // v zimě, kdy se k modelu a ptákům přidá i dávka všech tří mříží.
  const delta = await page.evaluate(async ([ox, oz]) => {
    const g = window.game, r = g.renderer, garden = g.scene.getObjectByName('valdstejnska');
    g.time.setDate(2026, 12, 15); await g.waitSim(.2);
    const auto = r.shadowMap.autoUpdate, reset = r.info.autoReset;
    r.shadowMap.autoUpdate = false; r.info.autoReset = true;
    const c = g.camera.clone(), y = g.terrain.heightAt(ox + 169, oz + 6);
    c.position.set(ox + 169, y + 1.8, oz + 6); c.lookAt(ox + 80, y + 3, oz + 10);
    try {
      garden.visible = false; r.render(g.scene, c);
      const { calls, triangles } = r.info.render;
      garden.visible = true; r.render(g.scene, c);
      return { calls: r.info.render.calls - calls, triangles: r.info.render.triangles - triangles };
    } finally { garden.visible = true; r.shadowMap.autoUpdate = auto; r.info.autoReset = reset; }
  }, origin);
  console.log('Přírůstek v zahradě (zavřeno):', delta);
  assert.ok(delta.calls > 0 && delta.calls <= 4);
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
