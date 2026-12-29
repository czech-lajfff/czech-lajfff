// Rozklad scény p2-01 (N01) na dlaždici 1/3 v pohledu z dálky.
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { installIprLodProbe } from './lib/ipr-lod-block.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await installIprLodProbe(page);
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 60000 });
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started);
  await clearWeather(page);
  const camera = [1350, 90, 1750], look = [800, 24, 1760], keys = ['1,3'];
  await page.evaluate(({ camera, look }) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.player.spawn(camera[0], camera[2], 0); g.player.avatar.root.visible = false;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    g.rig.update = () => { g.camera.position.set(...camera); g.camera.lookAt(...look); };
  }, { camera, look });
  await page.waitForFunction(keys => {
    const g = window.game;
    return g.world.isAreaLoaded(1350, 1750, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      keys.every(k => g.buildings.tiles.has(k));
  }, keys, { timeout: 90000 });
  await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
  const result = await page.evaluate(keys => {
    const g = window.game, r = g.renderer, oldShadow = r.shadowMap.autoUpdate;
    const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
      g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
    const vis = animated.map(o => o.visible); animated.forEach(o => { o.visible = false; });
    r.shadowMap.autoUpdate = false;
    const measure = () => { r.render(g.scene, g.camera); return { calls: r.info.render.calls, triangles: r.info.render.triangles }; };
    const whole = measure(), tiles = {};
    for (const key of keys) {
      const near = g.buildings.tiles.get(key).meshes, nearVis = near.map(m => m.visible), lod = window.iprLodBlock(key), lodVis = lod.visible;
      near.forEach(m => { m.visible = false; }); lod.visible = false;
      const rest = measure();
      near.forEach((m, i) => { m.visible = nearVis[i]; }); lod.visible = lodVis;
      tiles[key] = { calls: whole.calls - rest.calls, triangles: whole.triangles - rest.triangles };
    }
    animated.forEach((o, i) => { o.visible = vis[i]; }); r.shadowMap.autoUpdate = oldShadow;
    return { whole, tiles };
  }, keys);
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
