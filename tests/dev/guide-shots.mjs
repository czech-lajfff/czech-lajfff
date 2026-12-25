// Stejná kamera před orlojem v main (--baseline) a s průvodcem. Bez změny davu se zapnutím mise.
// GAME_URL=... PW_GL=mesa xvfb-run -a node tests/dev/guide-shots.mjs cesta.jpg [--baseline]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const baseline = process.argv.includes('--baseline');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
try {
  await fixClock(page, [2026, 6, 15]);
  await page.addInitScript(() => {
    let seed = 68;
    Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300_000 });
  await clearWeather(page);
  const [x, z] = toLocal(50.08700, 14.42078);
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.player.spawn(x + 16, z - 8, 0);
    g.input.mouseDX = 0;
    g.rig.update = () => {
      const px = x + 23, pz = z - 12, py = g.collision.groundAt(px, pz).y + 1.65;
      g.camera.position.set(px, py, pz);
      g.camera.lookAt(x + 4, py + 1, z - 5);
    };
  }, { x, z });
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos, w = g.world;
    return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 600) && w.lodPending === 0 && w.pendingApply === 0 && !g.terrain.uploading;
  }, null, { timeout: 60_000 * T });
  await page.evaluate(async baseline => {
    const g = window.game;
    if (!baseline) g.input.press('KeyF');
    await g.waitSim(1);
    document.querySelectorAll('#hud-notify, #hud-prompt').forEach(el => { el.style.visibility = 'hidden'; });
  }, baseline);
  if (!baseline) {
    assert.equal(await page.evaluate(() => window.game.guide.group.size), 4);
    assert.match(await page.locator('#hud-mission').innerText(), /Orloj z roku 1410/);
  }
  await page.screenshot({ path: process.argv[2], type: 'jpeg', quality: 91 });
  const info = await page.evaluate(() => {
    const g = window.game, r = g.renderer;
    const run = () => {
      const before = r.shadowMap.render;
      let shadowCalls = 0, shadowTris = 0;
      r.shadowMap.render = function (...args) {
        const d = r.info.render.calls, t = r.info.render.triangles;
        before.apply(this, args);
        shadowCalls = r.info.render.calls - d; shadowTris = r.info.render.triangles - t;
      };
      try {
        r.render(g.scene, g.camera);
        return { calls: r.info.render.calls, tris: r.info.render.triangles, shadowCalls, shadowTris };
      } finally { r.shadowMap.render = before; }
    };
    const group = g.guide?.group.list ?? [];
    const shown = run();
    const mesh = g.people.mesh;
    const ids = group.filter(p => mesh.getVisibleAt(p.id)).map(p => p.id);
    for (const id of ids) mesh.setVisibleAt(id, false);
    try { return { shown, withoutTourists: run(), visibleTourists: ids.length }; }
    finally { for (const id of ids) mesh.setVisibleAt(id, true); }
  });
  console.log(JSON.stringify(info));
  assert.deepEqual(errors, [], 'Chyby v konzoli');
} finally { await browser.close(); }
