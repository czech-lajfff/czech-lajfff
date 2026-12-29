// Snímky N07 ve dne, v noci, z dálky a z letadla nad t_0_3.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p2-n07/screenshots';
mkdirSync(out, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const errors = [];
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  const renderer = await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg, seconds = 60) => page.waitForFunction(fn, arg, { timeout: seconds * 1000 * T });
  await until(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(element => { element.style.visibility = 'hidden'; });
  });

  const center = { x: 250, z: 1750 }, key = '0,3';
  const spawn = await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    return g.terrain.heightAt(x, z);
  }, center);
  await until(([x, z, key]) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 650) && g.world.tiles.has(key) && g.buildings.tiles.has(key) &&
      g.world.pendingApply === 0 && g.world.lodDone && !g.world.iprQueue.size && !g.terrain.uploading;
  }, [center.x, center.z, key]);

  const shot = async (label, eye, target, hour) => {
    await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
    await until(night => night ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, hour >= 20);
    await page.evaluate(({ eye, target }) => {
      const g = window.game;
      g.rig.update = () => {
        g.camera.position.set(...eye);
        g.camera.lookAt(...target);
        g.camera.updateMatrixWorld();
      };
    }, { eye, target });
    await waitForSim(page, .45, Math.max(30_000, (.45) * 6000));
    const file = join(out, `p2-n07-${label}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 90 });
    return { file, hour, eye, target, terrain: spawn };
  };

  const views = [];
  views.push(await shot('den', [145, spawn + 48, 1532], [137, spawn + 21, 1508], 13));
  views.push(await shot('noc', [145, spawn + 48, 1532], [137, spawn + 21, 1508], 22));
  views.push(await shot('dalky', [250, spawn + 270, 1760], [250, spawn + 8, 1750], 13));

  const plane = await page.evaluate(({ x, z }) => {
    const g = window.game;
    g.time.seconds = 13 * 3600;
    g.economy.money = 100_000;
    const v = g.vehicles.vehicles.find(item => item.kind === 'plane');
    if (!v) throw new Error('Chybí hráčovo letadlo.');
    v.paid = true;
    g.player.spawn(x + 3, z, 0);
    g.vehicles.enter(v);
    v.pos.set(x, g.terrain.heightAt(x, z) + 180, z);
    v.vel.set(0, 0, 0);
    v.heading = Math.PI / 2;
    v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0 }, v.heading);
    v.airborne = true;
    v.model.root.position.copy(v.pos);
    v.model.root.quaternion.copy(v.quat);
    v.model.root.visible = true;
    // Zastavit let na jednom místě, kamera i letadlo stále používají skutečný model vozidla.
    g.vehicles.fly = () => {};
    g.rig.update = () => {
      g.camera.position.set(v.pos.x + 32, v.pos.y + 15, v.pos.z + 36);
      g.camera.lookAt(x, g.terrain.heightAt(x, z) + 20, z);
      g.camera.updateMatrixWorld();
    };
    return { x: v.pos.x, y: v.pos.y, z: v.pos.z, airborne: v.airborne, current: g.vehicles.current === v };
  }, center);
  assert.ok(plane.airborne && plane.current);
  await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
  const planeFile = join(out, 'p2-n07-letadlo.jpg');
  await page.screenshot({ path: planeFile, type: 'jpeg', quality: 90 });
  views.push({ label: 'letadlo', file: planeFile, ...plane });

  assert.deepEqual(errors, [], 'Chyby prohlížeče');
  writeFileSync(join(out, 'p2-n07-views.json'), JSON.stringify({ renderer, views, errors }, null, 2) + '\n');
  console.log(JSON.stringify({ renderer, views, errors }, null, 2));
} finally {
  await browser.close();
}
