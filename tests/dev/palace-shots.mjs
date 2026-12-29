// Stejný pohled na hlavní průčelí před výměnou OSM částí i po ní.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/palace';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 15 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  for (const [name, x, z, height, tx, tz, ty, fov] of [
    ['muzeum', 577, 833, 2.4, 686, 950, 26, 42],
    ['rudolfinum', -506, -175, 3.2, -415, -258, 12, 38],
  ]) {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
      g.renderer.setAnimationLoop(t => g.frame(t));
    }, [x, z]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    const stats = await page.evaluate(([x, z, height, tx, tz, ty, fov]) => {
      const g = window.game;
      g.renderer.setAnimationLoop(null);
      g.camera.position.set(x, height + g.terrain.heightAt(x,z), z);
      g.camera.lookAt(tx, ty + g.terrain.heightAt(tx,tz), tz);
      g.camera.fov = fov; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
      g.player.avatar.root.visible = false;
      g.city.weather.wet = 0; g.city.weather.snowCover = 0;
      g.renderer.shadowMap.autoUpdate = false; g.renderer.info.autoReset = true;
      g.renderer.render(g.scene, g.camera);
      g.renderer.shadowMap.autoUpdate = true;
      return [g.renderer.info.render.calls, g.renderer.info.render.triangles];
    }, [x, z, height, tx, tz, ty, fov]);
    await page.screenshot({ path: `${out}/${name}-den.jpg`, type: 'jpeg', quality: 90 });
    console.log(name, ...stats);
  }
  if (errors.length) throw Error(errors.join('\n'));
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
