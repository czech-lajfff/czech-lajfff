// Z protějšího chodníku přes úzkou Jeruzalémskou; stejný skript funguje i proti main bez modelu.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/synagoga';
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
  const eye = [752.9, 325.1];
  await page.evaluate(([x,z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 15 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.player.spawn(x, z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
  }, eye);
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    const site = g.landmarks.sites.find(s => s.name === 'Jubilejní synagoga');
    return (!site || site.placed) && !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
  }, null, { timeout: 60000 * T });
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  const stats = await page.evaluate(([x,z]) => {
    const g = window.game;
    g.renderer.setAnimationLoop(null);
    g.camera.position.set(x, 2 + g.terrain.heightAt(x,z), z);
    g.camera.lookAt(761.1, 8.6 + g.terrain.heightAt(761.1,315.9), 315.9);
    g.camera.fov = 79; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld();
    g.player.avatar.root.visible = false;
    g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    // Rozlišit vlastní cenu památky od proměnlivého počtu chodců a vozů ve stejném záběru.
    const r = g.renderer, render = r.renderBufferDirect.bind(r);
    let landmarkCalls = 0, landmarkTris = 0;
    r.renderBufferDirect = (...args) => {
      const [camera, , , , object] = args;
      const before = [r.info.render.calls, r.info.render.triangles];
      render(...args);
      if (camera === g.camera && object.name.startsWith('landmarks:')) {
        landmarkCalls += r.info.render.calls - before[0];
        landmarkTris += r.info.render.triangles - before[1];
      }
    };
    g.renderer.render(g.scene, g.camera);
    r.renderBufferDirect = render;
    return [g.renderer.info.render.calls, g.renderer.info.render.triangles, { landmarkCalls, landmarkTris }];
  }, eye);
  await page.screenshot({ path: `${out}/jeruzalemska-den.jpg`, type: 'jpeg', quality: 90 });
  console.log('Jeruzalémská:', ...stats);
  if (errors.length) throw Error(errors.join('\n'));
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
