// Krátký vizuální vzorek P2-03: den, noc a skutečný let v cílové dlaždici.
// Spouští se proti běžícímu Vite přes GAME_URL, s PW_GL=mesa pod Xvfb.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = key => process.argv.find(x => x.startsWith(`--${key}=`))?.slice(key.length + 3);
const out = resolve(arg('out') ?? `${process.env.HOME}/vysledek/N03/snimky`);
mkdirSync(out, { recursive: true });
const date = [2026, 6, 15], center = { x: 1239, z: 1251 };
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [], loaded = new Set();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.ok() && r.url().includes('/ipr-3d/')) loaded.add(r.url().split('/').pop()); });
  await fixClock(page, date);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60_000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 45_000 * T });
  await clearWeather(page);
  const waitTile = async () => page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return g?.world.isAreaLoaded(x, z, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.has('2,2') && !g.terrain.uploading;
  }, center, { timeout: 90_000 * T });
  const placeCamera = async ({ x, z, y, look }) => page.evaluate(({ x, z, y, look }) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.player.setVisible(false);
    g.rig.target.copy(g.player.pos); g.rig.snap();
    g.rig.update = () => {
      g.camera.position.set(x, y ?? g.terrain.heightAt(x, z) + 1.65, z);
      g.camera.lookAt(...look);
    };
  }, { x, z, y, look });
  const scene = async (hour, weather = 'clear') => page.evaluate(({ date, hour, weather }) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = hour * 3600; g.time.paused = true;
    g.city.weather.force(weather, 48, true); g.city.weather.snowCover = g.city.weather.wet = 0;
  }, { date, hour, weather });
  const capture = async (name, view, hour) => {
    await scene(hour);
    await placeCamera(view);
    await waitTile();
    await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
    await page.screenshot({ path: `${out}/p2-n03-${name}.png` });
    return page.evaluate(() => {
      const g = window.game, r = g.renderer;
      r.info.reset(); r.render(g.scene, g.camera);
      return { calls: r.info.render.calls, triangles: r.info.render.triangles,
        tile: g.buildings.tiles.has('2,2'), camera: g.camera.position.toArray() };
    });
  };
  const views = {
    day: { x: 1210, z: 1280, look: [1245, 24, 1250] },
    night: { x: 1210, z: 1280, look: [1245, 24, 1250] },
    distance: { x: 1360, y: 220, z: 1320, look: [1200, 20, 1300] },
  };
  const report = {
    day: await capture('den', views.day, 13),
    night: await capture('noc', views.night, 22),
    distance: await capture('dalky', views.distance, 13),
  };

  // Skutečný plane mód, ustálený nad dlaždicí bez posunu počas softwarového renderování.
  await page.evaluate(({ x, z }) => {
    const g = window.game;
    delete g.rig.update;
    const plane = g.vehicles.current ?? g.vehicles.vehicles.find(v => v.kind === 'plane');
    if (!plane) throw new Error('Nenašlo se herní letadlo.');
    if (!g.vehicles.current) { g.player.spawn(plane.pos.x + 3, plane.pos.z); g.vehicles.enter(plane); }
    plane.heading = 0; plane.pos.set(x, 200, z);
    plane.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
    plane.vel.set(0, 0, 0); plane.airborne = true; plane.throttle = 0;
    g.rig.target.copy(plane.pos); g.rig.snap();
    window.__p2Plane = plane;
    window.__p2PlaneHold = setInterval(() => { plane.vel.set(0, 0, 0); }, 0);
  }, center);
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  await page.screenshot({ path: `${out}/p2-n03-letadlo.png` });
  report.plane = await page.evaluate(() => {
    const g = window.game, r = g.renderer;
    r.info.reset(); r.render(g.scene, g.camera);
    return { mode: g.vehicles.current?.kind, calls: r.info.render.calls,
      triangles: r.info.render.triangles, camera: g.camera.position.toArray() };
  });
  await page.evaluate(() => clearInterval(window.__p2PlaneHold));
  assert.equal(report.plane.mode, 'plane');
  assert(loaded.has('t_2_2.bin'), 'Prohlížeč nenačetl IPRZ dlaždici t_2_2.bin.');
  assert.deepEqual(errors, [], 'Prohlížeč hlásil chybu.');
  writeFileSync(`${out}/p2-n03-sample.json`, JSON.stringify({ loaded: [...loaded], report }, null, 2) + '\n');
  console.log(JSON.stringify({ loaded: [...loaded], report }, null, 2));
} finally {
  await browser.close();
}
