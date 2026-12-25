// Přivolání vozidla a přepsání gravitace/tření jsou dostupné jen v božské relaci.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, describe } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('mode', 'god');
  url.searchParams.set('title', '1');
  url.searchParams.set('quality', 'low');
  await page.addInitScript(() => {
    localStorage.removeItem('prague-life-god-save');
    localStorage.removeItem('prague-life-save');
  });
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { input: 'mouse', buttonTimeout: 30_000, force: true, ready: false });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 180000 });
  await page.evaluate(() => window.game.physics.loadAfterFrame());
  await page.keyboard.press('F2');
  await page.waitForSelector('#god-panel[open]');

  await page.selectOption('#god-gravity', 'mars');
  await page.locator('#god-slippery').check();
  await page.waitForFunction(() => window.game.player.godGravity === 3.73 &&
    window.game.player.godSurfaceGrip < 0.1 && window.game.vehicles.surfaceGrip < 0.1 &&
    window.game.physics.gravityMagnitude === 3.73 && window.game.physics.slipperySurface &&
    Math.abs(window.game.physics.world.gravity.y + 3.73) < 1e-6);

  const summon = async (choice, predicate) => {
    await page.selectOption('#god-vehicle', choice);
    await page.click('#god-summon');
    await page.waitForFunction(predicate, null, { timeout: 180000 });
    const state = await page.evaluate(() => {
      const g = window.game;
      const v = g.vehicles.vehicles.find(q => q.godSummoned);
      return {
        kind: v.kind, body: v.carSpec?.body, paid: v.paid, persistent: v.persistent,
        pos: [v.pos.x, v.pos.y, v.pos.z], radius: v.carSpec
          ? Math.hypot(v.carSpec.length / 2, v.carSpec.width / 2) + .25
          : v.kind === 'plane' ? 6.5 : v.kind === 'boat' ? 4.2 : 1.2,
        surface: g.collision.groundAt(v.pos.x, v.pos.z, v.kind === 'boat' || v.kind === 'paddle' ? -Infinity : Infinity),
        safe: !g.collision.inside(v.pos.x, v.pos.z, v.pos.y + .5) &&
          !g.collision.resolve(v.pos.x, v.pos.z, v.carSpec
            ? Math.hypot(v.carSpec.length / 2, v.carSpec.width / 2) + .25
            : v.kind === 'plane' ? 6.5 : v.kind === 'boat' ? 4.2 : 1.2,
            v.pos.y + .1, v.carSpec?.height ?? 3.6).hit,
        playerDistance: Math.hypot(v.pos.x - g.player.pos.x, v.pos.z - g.player.pos.z),
        godCount: g.vehicles.vehicles.filter(q => q.godSummoned).length,
      };
    });
    assert.equal(state.paid, true, 'přivolané vozidlo je bezplatné');
    assert.equal(state.persistent, true, 'přivolané vozidlo zůstává ve světě');
    assert.equal(state.safe, true, 'vozidlo stojí mimo dům');
    assert.ok(state.playerDistance > state.radius + .5, 'vozidlo se nepřekrývá s hráčem');
    assert.equal(state.godCount, 1, 'předchozí neobsazené přivolané vozidlo bylo nahrazeno');
    return state;
  };

  const car = await summon('body:hatchback', () => window.game.vehicles.vehicles.some(v => v.godSummoned));
  assert.equal(car.kind, 'car');
  assert.equal(car.body, 'hatchback');
  const boat = await summon('boat', () => window.game.vehicles.vehicles.some(v => v.godSummoned && v.kind === 'boat'));
  assert.equal(boat.surface.water, true, 'loď stojí na hladině Vltavy');
  const plane = await summon('plane', () => window.game.vehicles.vehicles.some(v => v.godSummoned && v.kind === 'plane'));
  assert.equal(plane.surface.water, false, 'letadlo stojí na souši');

  await page.click('#god-close');
  await page.waitForFunction(() => {
    const g = window.game, v = g.vehicles.vehicles.find(q => q.godSummoned);
    return !!v && v.kind === 'plane' && v.model.root.visible && g.renderer.info.render.calls > 0;
  }, null, { timeout: 30000 });
  const rendered = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.vehicles.find(q => q.godSummoned);
    let meshVisible = false;
    v.model.root.traverse(o => { if (o.isMesh && o.visible) meshVisible = true; });
    return { inVehicleScene: v.model.root.parent === g.vehicles.group, visible: meshVisible,
      calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
  });
  assert.ok(rendered.inVehicleScene && rendered.visible, 'letadlo se po zavření panelu vykreslí ve scéně');
  assert.ok(rendered.calls <= 150 && rendered.triangles <= 400000, 'scéna zůstává v rozpočtu kreslení');
  if (process.env.GOD_VEHICLE_SHOTS) {
    mkdirSync(process.env.GOD_VEHICLE_SHOTS, { recursive: true });
    await page.evaluate(() => {
      const g = window.game, v = g.vehicles.vehicles.find(q => q.godSummoned);
      const dx = v.pos.x - g.player.pos.x, dz = v.pos.z - g.player.pos.z;
      const heading = Math.atan2(dx, dz), distance = 10;
      g.player.spawn(v.pos.x - Math.sin(heading) * distance, v.pos.z - Math.cos(heading) * distance, heading, v.pos.y);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      g.rig.yaw = heading; g.rig.pitch = 0.12; g.rig.distance = 12; g.rig.targetDistance = 12;
    });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${process.env.GOD_VEHICLE_SHOTS}/vozidlo.png` });
  }
  await page.click('#god-panel-button', { force: true });
  await page.waitForSelector('#god-panel[open]');

  await page.click('#god-leave');
  await page.waitForFunction(() => document.querySelector('.title-kicker')?.textContent === 'Real life mode');
  await startGame(page, { input: 'mouse', buttonTimeout: 30_000, force: true, ready: false });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 180000 });
  const real = await page.evaluate(() => ({
    god: window.game.player.godMode,
    gravity: window.game.physics.gravityMagnitude,
    slippery: window.game.physics.slipperySurface,
    summoned: window.game.vehicles.vehicles.some(v => v.godSummoned),
    live: window.game.time.live,
  }));
  assert.deepEqual(real, { god: false, gravity: 9.81, slippery: false, summoned: false, live: true });
  assert.deepEqual(errors, [], `chyby v konzoli: ${errors.join(' | ')}`);
  console.log('Auto, loď, letadlo, gravitace, led a návrat do skutečnosti: OK');
} finally {
  await browser.close();
}
