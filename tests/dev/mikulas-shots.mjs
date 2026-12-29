// Dvě pevné kamery (#215); na Karlově mostě delší ohnisko pro rozlišení obou věží.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const out = process.argv[2] ?? 'test-results/mikulas';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href); await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 15 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true); g.city.weather.wet = g.city.weather.snowCover = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  for (const [name, x, z, y, tx, tz, ty, fov] of [
    ['most', -962, 54.5, 14, -1279, -52, 73, 26],
    ['namesti', -1366, -29, 24, -1327, -52, 38, 63],
  ]) {
    await page.evaluate(([x,z,y,tx,tz,ty,fov]) => {
      const g = window.game;
      g.player.spawn(x,z,0); g.settings.fov = fov;
      g.rig.update = () => { g.camera.position.set(x,y,z); g.camera.lookAt(tx,ty,tz); };
      g.player.avatar.root.visible = false;
    }, [x,z,y,tx,tz,ty,fov]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return !g.world.missingAround(p.x,p.z).missing && !g.world.lodPending && !g.terrain.uploading;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
    const stats = await page.evaluate(() => {
      const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false; r.info.reset(); r.render(g.scene,g.camera);
      const result = [r.info.render.calls,r.info.render.triangles];
      r.shadowMap.autoUpdate = auto;
      return result;
    });
    console.log(name, 'draw cally / trojúhelníky:', ...stats);
    await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 90 });
  }
  if (errors.length) throw Error(errors.join('\n'));
  console.log('✓ bez chyb v konzoli');
} finally { await browser.close(); }
