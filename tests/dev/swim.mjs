import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game.started);
  // Okraj skutečné mostovky nad vodou, přechod do volného pádu (bez změny fyziky nebo výšky dopadu).
  const initialMoney = await page.evaluate(() => window.game.economy.money);
  for (const godMode of [false, true]) {
    const result = await page.evaluate(async godMode => {
      const { toLocal } = await import('/src/geo/proj.ts');
      const g = window.game, p = g.player, [x, center] = toLocal(50.08648, 14.41135);
      p.godMode = godMode;
      g.economy.money = 25;
      let z = center;
      while (z < center + 40 && g.collision.groundAt(x, z).bridge) z += 0.1;
      p.spawn(x, z - 0.1);
      if (!g.collision.groundAt(x, z - 0.1).bridge) throw Error('Chybí mostovka');
      const before = g.economy.money, points = p.skills.fitness;
      p.vel.z = 4;
      let min = Infinity;
      for (let i = 0; i < 420; i++) {
        p.update(1 / 60, 0);
        if (p.swimming) min = Math.min(min, p.pos.y);
      }
      const wl = g.terrain.waterLevelAt(p.pos.x, p.pos.z);
      return { depth: wl - min, final: wl - p.pos.y, fine: before - g.economy.money, trained: p.skills.fitness - points };
    }, godMode);
    console.log(result);
    assert(result.depth > 1.5 && Math.abs(result.final - 1.15) < 0.01);
    assert.equal(result.fine, 0);
    assert.equal(result.trained, 0);
  }
  const boatResult = await page.evaluate(initialMoney => {
    const g = window.game, p = g.player;
    g.economy.money = initialMoney; // Obnov rozpočet na půjčení lodi.
    p.godMode = false; // Další část ověřuje proud a výdrž v civilním režimu.
    const [bx, bz] = g.terrain.water.pools.find(pool => pool.id === 'troja').seeds[0];
    const boat = g.vehicles.vehicles.find(v => v.kind === 'boat');
    boat.pos.set(bx, g.terrain.waterLevelAt(bx, bz), bz);
    g.vehicles.enter(boat);
    g.vehicles.tryExit();
    const air = !p.swimming && !p.onGround && p.pos.y > boat.pos.y;
    for (let i = 0; i < 240; i++) p.update(1 / 60, 0);
    const start = p.pos.clone(), stamina = p.stamina;
    for (let i = 0; i < 120; i++) p.update(1 / 60, 0, 100, false, 1);
    return { air, swimming: p.swimming, drift: p.pos.distanceTo(start), drain: stamina - p.stamina };
  }, initialMoney);
  assert(boatResult.air && boatResult.swimming && boatResult.drift > 0.6 && boatResult.drain > 0.04);
  // Rašínovo nábřeží: z vody přes konkrétní nízký okraj a zase zpět do řeky.
  await page.evaluate(() => window.game.player.spawn(-494, 2020));
  await page.waitForFunction(() => window.game.world.missingAround(-494, 2020).missing === 0, null, { timeout: 120000 });
  const shore = await page.evaluate(() => {
    const { player: p, terrain, input, economy } = window.game, before = economy.money;
    const x = -519, z = 1940, wl = terrain.waterLevelAt(x, z);
    p.spawn(x, z, 0, -Infinity);
    input.setVirtual('KeyW', 1);
    for (let i = 0; i < 100; i++) p.update(1 / 60, Math.PI / 2);
    const climbed = p.onGround && !p.swimming && p.pos.x > x + 1 && p.pos.y > wl;
    for (let i = 0; i < 90 && p.pos.x > x + 0.6; i++) p.update(1 / 60, -Math.PI / 2);
    input.press('Space');
    p.update(1 / 60, -Math.PI / 2);
    input.endFrame();
    for (let i = 0; i < 180; i++) p.update(1 / 60, -Math.PI / 2);
    input.setVirtual('KeyW', 0);
    return { climbed, swimming: p.swimming, fine: before - economy.money };
  });
  assert.deepEqual(shore, { climbed: true, swimming: true, fine: 0 });
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
