// Průlet letadlem nad dlaždicí 1/4; letadlo zůstává na místě, aby se stabilně změřila scéna.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (key, fallback) => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const out = arg('out', 'test-results/p2-n08-flight');
mkdirSync(out, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  const loaded = new Set();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => {
    if (response.ok() && new URL(response.url()).pathname.endsWith('/ipr-3d/t_1_4.bin')) loaded.add(response.url());
  });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 * T });
  await clearWeather(page);
  const result = await page.evaluate(async () => {
    const g = window.game;
    g.time.seconds = 13 * 3600;
    const v = g.vehicles.vehicles.find(plane => plane.kind === 'plane');
    if (!v) throw new Error('Letadlo ve hře chybí.');
    const x = 750, z = 2250, y = g.terrain.heightAt(x, z) + 150;
    g.player.spawn(v.pos.x + 3, v.pos.z);
    g.vehicles.enter(v);
    v.heading = 0;
    v.pos.set(x, y, z);
    v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
    v.vel.set(0, 0, 0);
    v.airborne = true;
    v.throttle = 0;
    g.rig.target.copy(v.pos);
    g.rig.snap();
    return { x, z, y };
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.tiles.has('1,4') && g.buildings.tiles.has('1,4') && g.world.pendingApply === 0 && g.world.lodDone;
  }, null, { timeout: 120_000 * T });
  await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
  const counts = await page.evaluate(() => {
    const g = window.game, renderer = g.renderer;
    renderer.render(g.scene, g.camera);
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      tileMeshes: g.buildings.tiles.get('1,4').meshes.length };
  });
  assert.ok(counts.tileMeshes > 0, 'V dlaždici 1/4 nejsou vykreslované budovy.');
  assert.ok(loaded.size, 'Doplněk IPR pro dlaždici 1/4 se nenačetl.');
  await page.screenshot({ path: `${out}/letadlo-150m.jpg`, type: 'jpeg', quality: 87 });
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
  console.log('Průlet N08', JSON.stringify({ ...result, ...counts, iprLoaded: loaded.size > 0 }));
} finally {
  await browser.close();
}
