// Jediný zastavený snímek: rozdíl po vypnutí dávky, překreslení českého atlasu do angličtiny a LOD při odletu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage({ locale: 'cs-CZ' }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await page.evaluate(([x, z]) => {
    const g = window.game; g.player.spawn(x, z, Math.PI); g.rig.target.copy(g.player.pos); g.rig.snap();
  }, toLocal(50.08604484, 14.41447189));
  await page.waitForFunction(([x, z]) => {
    const g = window.game;
    return g.world.tilesNear(x, z, 120).some(tile => tile.signs?.some(s => Math.hypot(s.x - x, s.z - z) < 1));
  }, toLocal(50.08599729, 14.41449236), { timeout: 90000 });
  const result = await page.evaluate(([x, z]) => {
    const g = window.game, sys = g.shopSigns, mesh = sys.mesh, r = g.renderer;
    // Samostatná kamera: měření nemůže zachytit přechod orbitální kamery po teleportu.
    const camera = g.camera.clone(), cam = camera.position, image = mesh.material.map.image;
    const s = g.world.tilesNear(x, z, 120).flatMap(tile => tile.signs ?? []).find(s => Math.hypot(s.x - x, s.z - z) < 1);
    cam.set(s.x + 5 * s.nx, s.y - 1, s.z + 5 * s.nz); camera.lookAt(s.x, s.y, s.z);
    camera.updateMatrixWorld();
    g.setSettings({ ...g.settings, language: 'cs' }); sys.update(g.world, cam);
    const cs = image.toDataURL(); g.setSettings({ ...g.settings, language: 'en' }); sys.update(g.world, cam);
    const changed = cs !== image.toDataURL();
    r.shadowMap.autoUpdate = false; r.info.autoReset = true;
    const sample = visible => { mesh.visible = visible; r.render(g.scene, camera); return [r.info.render.calls, r.info.render.triangles]; };
    const off = sample(false), on = sample(true);
    const high = cam.clone(); high.y += 400; sys.update(g.world, high);
    return { calls: on[0] - off[0], triangles: on[1] - off[1], changed, hidden: !mesh.visible };
  }, toLocal(50.08599729, 14.41449236));
  console.log('Štíty v Karlově:', result);
  assert.equal(result.calls, 1); assert.ok(result.triangles >= 2); assert.ok(result.changed && result.hidden);
  assert.deepEqual(errors, []);
} finally { await b.close(); }
