// Checks a shared luggage batch on pedestrians and a live city/weather view in a booked-room scene.
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.env.G20_SHOTS ?? 'test-results/lodging-travel';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 });
  await waitGameProgress(page, { timeout: 30_000 * T });
  await clearWeather(page);
  await page.waitForFunction(() => window.game.city.peds.list.some((p) => !p.group), null, { timeout: 30_000 * T });
  await page.evaluate(async () => {
    const g = window.game;
    g.time.seconds = 15 * 3600;
    g.time.paused = true;
    g.player.avatar.root.visible = false;
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    const ped = g.city.peds.list.find((p) => !p.group);
    if (!ped) throw new Error('Po spuštění se nevytvořil chodec pro vizuální test.');
    const x = g.player.pos.x, z = g.player.pos.z + 2.8;
    ped.x = x; ped.z = z; ped.y = g.terrain.heightAt(x, z); ped.h = 0;
    if (ped.draw) ped.draw.heading = 0;
    ped.luggage = false; delete ped.travelGoal;
    ped.state = (await import('/src/people/rig.ts')).STATE.WALK;
    g.peds.update = () => g.city.peds.view.write([ped], false, 0, g.camera.position);
    g.rig.update = () => {
      g.camera.position.set(x + 2.0, ped.y + 1.65, z + 4.6);
      g.camera.lookAt(x, ped.y + .95, z);
      g.camera.updateMatrixWorld(true);
    };
    g.rig.update();
    g.city.peds.view.write([ped], false, 0, g.camera.position);
    window.__g20Traveler = ped;
  });
  await page.waitForTimeout(1_000 * T);
  await page.screenshot({ path: `${out}/mesto-pred.png` });
  const luggage = await page.evaluate(() => {
    const g = window.game, ped = window.__g20Traveler;
    ped.luggage = true;
    g.city.peds.view.write([ped], false, 0, g.camera.position);
    const bag = g.city.peds.view.luggage;
    return { luggageCount: bag.count, name: bag.name, visible: bag.visible };
  });
  assert.equal(luggage.name, 'pedestrian-luggage');
  assert.equal(luggage.luggageCount, 1, 'zavazadlo musí být vykresleno v jedné dávce');
  const withLuggage = await page.evaluate(() => {
    const g = window.game;
    const bag = g.city.peds.view.luggage;
    g.renderer.info.reset();
    g.renderer.render(g.scene, g.camera);
    const withBag = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
    bag.visible = false;
    g.renderer.info.reset();
    g.renderer.render(g.scene, g.camera);
    const withoutBag = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
    bag.visible = true;
    return { ...withBag, callsAdded: withBag.calls - withoutBag.calls,
      trianglesAdded: withBag.triangles - withoutBag.triangles, sceneHasBag: g.scene.children.includes(bag) };
  });
  assert.ok(withLuggage.calls <= 150 && withLuggage.triangles <= 400_000,
    `scéna s kufrem překročila výkonový strop: ${JSON.stringify(withLuggage)}`);
  assert.equal(withLuggage.callsAdded, 1, 'celý dav zavazadel musí být jediný dodatečný draw call');
  await page.waitForTimeout(1_000 * T);
  await page.screenshot({ path: `${out}/mesto-po.png` });

  await page.evaluate(() => {
    const g = window.game;
    const p = g.player.pos;
    const y = g.terrain.heightAt(p.x, p.z);
    const date = g.time.today;
    g.lodging.load({ v: 2, id: -1, kind: 'apartment', day: Date.UTC(date.y, date.m - 1, date.d) / 86_400_000,
      nights: 1, paid: true, inside: false });
    g.interiors.enter('lodging:apartment', 'Pokoj', p.x, p.z, 42, undefined, {
      cityView: { x: p.x, z: p.z, y, heading: Math.PI },
    });
    g.rig.update = () => {
      g.camera.position.set(0, 1.82, 2.1);
      g.camera.lookAt(1.7, 1.95, -1.15);
    };
    g.player.avatar.root.visible = false;
  });
  await page.waitForFunction(() => window.game.interiors.scene && !window.game.fading, null, { timeout: 60_000 * T });
  await page.waitForFunction(() => window.game.interiors.windowView?.captures > 0, null, { timeout: 30_000 * T });
  const clearView = await page.evaluate(() => {
    const g = window.game, view = g.interiors.windowView;
    const bytes = new Uint8Array(view.target.width * view.target.height * 4);
    g.renderer.readRenderTargetPixels(view.target, 0, 0, view.target.width, view.target.height, bytes);
    window.__g20WindowPixels = bytes;
    let min = 255, max = 0, sum = 0, sum2 = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      const v = (bytes[i] + bytes[i + 1] + bytes[i + 2]) / 3;
      min = Math.min(min, v); max = Math.max(max, v); sum += v; sum2 += v * v;
    }
    const n = bytes.length / 4, mean = sum / n;
    return { captures: view.captures, min, max, variance: sum2 / n - mean * mean };
  });
  assert.ok(clearView.max - clearView.min > 18 && clearView.variance > 20, `okno nezachytilo členitou scénu: ${JSON.stringify(clearView)}`);
  await page.screenshot({ path: `${out}/pokoj-vyhled-po.png` });

  // Počet až v okamžiku změny: během předchozího snímku obrazovky se okno mohlo překreslit ještě za starého počasí.
  const oldCaptures = await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 22 * 3600;
    g.city.weather.force('rain', 48, true);
    return g.interiors.windowView.captures;
  });
  await page.waitForFunction(n => window.game.interiors.windowView?.captures > n, oldCaptures, { timeout: 30_000 * T });
  const weatherChange = await page.evaluate(() => {
    const g = window.game, view = g.interiors.windowView;
    const current = new Uint8Array(view.target.width * view.target.height * 4);
    g.renderer.readRenderTargetPixels(view.target, 0, 0, view.target.width, view.target.height, current);
    const previous = window.__g20WindowPixels;
    let changed = 0;
    for (let i = 0; i < current.length; i += 4) {
      const delta = Math.abs(current[i] - previous[i]) + Math.abs(current[i + 1] - previous[i + 1]) + Math.abs(current[i + 2] - previous[i + 2]);
      if (delta > 24) changed++;
    }
    return { changed, pixels: current.length / 4 };
  });
  assert.ok(weatherChange.changed > weatherChange.pixels * 0.02, `obraz okna nereaguje na čas a počasí: ${JSON.stringify(weatherChange)}`);
  await page.screenshot({ path: `${out}/pokoj-vyhled-dest-po.png` });
  assert.deepEqual(errors, []);
  console.log(`Kufr: sdílená dávka (${luggage.luggageCount}); okno: ${clearView.captures} snímků, rozptyl ${clearView.variance.toFixed(1)}, déšť změnil ${weatherChange.changed} bodů.`);
} finally {
  await browser.close();
}
