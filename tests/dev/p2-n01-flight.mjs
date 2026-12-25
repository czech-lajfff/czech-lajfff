// LOD a navazující dlaždice při krátkém letu nad t_1_3.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const out = resolve(process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/p2-n01/flight');
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
try {
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
  await startGame(page);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60000 });
  // Nejprve zkonstruovat okolí na zemi, aby krátký start letadlem začal už
  // nad načtenou cílovou dlaždicí, nikoli při studeném přiblížení z letiště.
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(800, 1700, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(800, 1700, 600) && g.world.pendingApply === 0 && g.world.lodDone &&
      g.buildings.tiles.has('1,3');
  }, null, { timeout: 90000 });
  await page.evaluate(() => {
    const g = window.game;
    const v = g.vehicles.vehicles.find(v => v.kind === 'plane');
    if (!v) throw new Error('Chybí letadlo.');
    v.pos.set(800, 150, 1750);
    g.player.spawn(v.pos.x + 3, v.pos.z);
    g.vehicles.enter(v);
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 14 * 3600;
    g.time.paused = false;
    g.city.weather.force('clear', 48, true);
    v.heading = 0;
    v.pos.set(800, 150, 1750);
    v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, 0);
    v.vel.set(0, 0, 50);
    v.airborne = true;
    v.throttle = 0.8;
    g.rig.target.copy(v.pos);
    g.rig.snap();
  });
  await page.waitForTimeout(4500);
  const observation = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    const p = v?.pos;
    return { mode: g.player.mode, kind: v?.kind, position: p ? [p.x, p.y, p.z] : null,
      loaded: ['1,3'].map(key => g.buildings.tiles.has(key)),
      render: { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles } };
  });
  assert.equal(observation.mode, 'vehicle');
  assert.equal(observation.kind, 'plane');
  assert.ok(observation.loaded.every(Boolean), `Chybí dlaždice pro let: ${JSON.stringify(observation)}`);
  await page.screenshot({ path: `${out}/p2-flight.png`, type: 'png' });
  writeFileSync(`${out}/p2-flight.json`, JSON.stringify(observation, null, 2) + '\n');
  assert.deepEqual(errors, []);
  console.log('✓ Letadlo nad Prahou 2, načtena t_1_3:', JSON.stringify(observation));
} finally {
  await browser.close();
}
