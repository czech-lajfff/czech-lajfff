// St Vitus Cathedral: nave entry, tower stair climb and transition from the gallery to the city.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const cathedralDoor = toLocal(50.090674, 14.399698);
const towerDoor = toLocal(50.090555, 14.400585);
const shot = process.env.VIT_SHOTS;
if (shot) mkdirSync(shot, { recursive: true });
const reference = process.argv.includes('--reference');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  await fixClock(page, [2026, 6, 15]);
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (fn, arg, timeout = 30_000 * T) => page.waitForFunction(fn, arg, { timeout });
  const time = (m, d, h) => ev(([m, d, h]) => {
    game.time.setDate(2026, m, d);
    game.time.seconds = h * 3600;
    game.time.paused = true;
  }, [m, d, h]);
  const key = async code => {
    await page.keyboard.down(code); await ev(() => game.waitSim(0.12)); await page.keyboard.up(code);
  };
  const move = async ([x, z], yaw = 0) => {
    await ev(([x, z, yaw]) => {
      game.player.spawn(x, z, yaw);
      game.rig.target.copy(game.player.pos);
      game.rig.yaw = yaw;
      game.rig.pitch = 0.04;
      game.rig.firstPerson = true;
      game.rig.snap();
    }, [x, z, yaw]);
    await wait(() => game.world.isAreaLoaded(game.player.pos.x, game.player.pos.z, 60) && !game.world.pendingApply);
  };
  const arrive = async (venue, point) => {
    await move(point);
    await wait(venue => game.attractions.doors.some(d => d.venue === venue && d.resolved), venue);
    const stand = await ev(venue => {
      const { x, z } = game.attractions.doors.find(d => d.venue === venue);
      return game.collision.freeSpot(x, z, 0.4, 0) ? [x, z] : null;
    }, venue);
    assert.ok(stand && Math.hypot(stand[0] - point[0], stand[1] - point[1]) <= 8.01, `Entrance is unreachable: ${venue}`);
    await move(stand);
  };
  const still = () => ev(() => game.waitSim(0.35));
  const screenshot = async name => {
    if (!shot) return;
    await still();
    await page.screenshot({ path: join(shot, `${name}.jpg`), quality: 87 });
  };
  const dialog = page.locator('#dialog:not(.hidden)');
  const choice = dialog.locator('button:not(.secondary)');
  const close = () => dialog.locator('button.secondary').click();
  const open = async name => {
    await wait(name => game.offers.some(o => o.label.includes(name)), name);
    await key('KeyE');
    await dialog.waitFor();
    assert.match(await dialog.locator('h2').innerText(), new RegExp(name));
  };
  const enter = async type => {
    await choice.click();
    await wait(type => game.interiors.current?.type === type && !game.fading, type);
  };
  const outdoor = () => wait(() => game.outdoors && !game.fading);
  const stats = () => ev(() => ({ ...game.renderer.info.render }));
  const checkBudget = async label => {
    await still();
    const { calls, triangles } = await stats();
    assert.ok(calls <= 150, `${label}: ${calls} draw calls > 150`);
    assert.ok(triangles <= 400_000, `${label}: ${triangles} triangles > 400,000`);
    console.log(`${label}: ${calls} draw calls, ${triangles} triangles`);
  };

  if (reference) {
    await ev(() => { game.city.weather.force('clear', 999, true); game.city.weather.wet = 0; game.city.weather.snowCover = 0; });
    await time(6, 15, 13);
    await move(cathedralDoor);
    const door = await ev(() => {
      const d = game.attractions.doors.find(d => d.venue === 'cathedral');
      return d && { x: d.x, z: d.z, interior: d.interior };
    });
    assert.ok(door?.interior, 'Reference build has no cathedral entrance.');
    await ev(d => game.interiors.enter(d.interior, 'Katedrála sv. Víta', d.x, d.z, 1), door);
    await wait(() => !!game.interiors.scene && !game.fading);
    await screenshot('katedrala-interier');
    await ev(() => { game.player.pos.set(0, 0, game.interiors.spots[0].z); game.player.sync(); });
    await key('KeyE');
    await outdoor();
    await ev(() => game.places.showViewpoint('Velká jižní věž katedrály sv. Víta', -1490.4, -345.2, 56, Math.PI * 16 / 180));
    await wait(() => game.places.inViewpoint && !game.fading);
    await screenshot('vez-vyhled');
    assert.deepEqual(errors, []);
    console.log('Reference interior and viewpoint: no console errors.');
  } else {
  await ev(() => { game.city.weather.force('clear', 999, true); game.city.weather.wet = 0; game.city.weather.snowCover = 0; });
  await time(6, 14, 10);
  await arrive('cathedral', cathedralDoor);
  const startingMoney = await ev(() => game.economy.money);
  await open('Katedrála sv. Víta');
  assert.match(await dialog.innerText(), /12:00/);
  assert.equal(await choice.count(), 0, 'Tour entry is unavailable during Sunday services.');
  await close();

  await time(12, 24, 12.5);
  await open('Katedrála sv. Víta');
  assert.equal(await choice.count(), 0, 'The announced Christmas Eve closure blocks entry.');
  await close();

  await time(6, 15, 13);
  await open('Katedrála sv. Víta');
  await enter('vit-cathedral');
  assert.equal(await ev(() => game.economy.money), startingMoney - 450);
  assert.equal(await ev(() => game.attractions.serialize().tickets.hrad), 20260616);
  await screenshot('katedrala-interier');
  await checkBudget('Katedrála – interiér');
  const naveCollision = await ev(() => {
    const c = game.player.collision;
    const wall = c.resolve(22.5, 0, 0.35, 0);
    const bench = c.resolve(-2.9, 13, 0.35, 0);
    const pier = c.resolve(4.8, -10, 0.35, 0);
    const sidePier = c.resolve(11.5, -12, 0.35, 0);
    const chapelPier = c.resolve(9.8, -10.2, 0.35, 0);
    const altar = c.resolve(0, -25.6, 0.35, 0);
    const chapelAltar = c.resolve(11.2, -7.5, 0.35, 0);
    const floors = [-19, -21.5, -24].map(z => c.groundAt(0, z, 0).y);
    return { wall: wall.hit, wallInside: wall.x <= 21.65, bench: bench.hit,
      piers: [pier.hit, sidePier.hit, chapelPier.hit], altar: altar.hit, chapelAltar: chapelAltar.hit, floors };
  });
  assert.ok(naveCollision.wall && naveCollision.wallInside, 'Nave collision keeps the player inside the perimeter walls.');
  assert.ok(naveCollision.bench && naveCollision.piers.every(Boolean), 'Benches and all three groups of piers have collision footprints.');
  assert.ok(naveCollision.altar && naveCollision.chapelAltar, 'Both generic altars block the player.');
  assert.deepEqual(naveCollision.floors, [0.24, 0.48, 0.72], 'Choir steps raise the walkable floor at each landing.');

  // Walk the full central aisle into the choir and back with Player physics, not teleportation.
  await ev(() => {
    const g = game;
    g.player.spawn(0, 23, Math.PI, 0);
    g.rig.yaw = Math.PI;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.input.setVirtual('KeyW', 1);
    g.input.setVirtual('ShiftLeft', 1);
  });
  await wait(() => game.player.pos.z < -23.1 && game.player.pos.y >= 0.7, null, 120_000 * T);
  const choirWalk = await ev(() => ({ z: game.player.pos.z, y: game.player.pos.y }));
  assert.ok(choirWalk.z < -23.1 && choirWalk.y >= 0.7, 'The player crosses the nave and climbs all choir landings.');
  await ev(() => {
    game.input.setVirtual('KeyW', 0);
    game.input.setVirtual('ShiftLeft', 0);
    game.player.vel.set(0, 0, 0);
    game.rig.yaw = 0;
    game.input.setVirtual('KeyW', 1);
  });
  await wait(() => game.player.pos.z > 21 && game.player.pos.y < 0.1, null, 120_000 * T);
  await ev(() => game.input.setVirtual('KeyW', 0));
  assert.ok(await ev(() => game.player.pos.z > 21 && game.player.pos.y < 0.1), 'The player descends the choir and returns through the nave.');
  await ev(() => { game.player.pos.set(0, 0, 25.7); game.player.sync(); });
  await key('KeyE');
  await outdoor();

  await arrive('southTower', towerDoor);
  await time(6, 15, 13);
  await open('Velká jižní věž');
  await enter('vit-tower');
  assert.equal(await ev(() => game.economy.money), startingMoney - 650);
  await screenshot('vez-schody-pata');
  await checkBudget('Velká jižní věž – schodiště');
  const stairCollision = await ev(() => {
    const c = game.player.collision, before = c.groundAt(-2.8, 0, 0).y;
    const blocked = c.resolve(0, 0, 0.35, 0);
    return { before, blocked: blocked.hit, radius: Math.hypot(blocked.x, blocked.z) };
  });
  assert.equal(stairCollision.before, 0);
  assert.ok(stairCollision.blocked && stairCollision.radius > 2.2, 'Collision keeps the player on the stair path.');

  // Walk every turn using normal Player physics; steer the camera along the spiral tangent each frame.
  await ev(() => {
    const g = game;
    window.__vitStairSteer = true;
    g.input.setVirtual('KeyW', 1);
    const steer = () => {
      if (!window.__vitStairSteer) return;
      g.rig.yaw = -Math.atan2(g.player.pos.z, g.player.pos.x);
      requestAnimationFrame(steer);
    };
    steer();
  });
  await wait(() => game.player.pos.y >= 55.8, null, 120_000 * T);
  await ev(() => { window.__vitStairSteer = false; game.input.setVirtual('KeyW', 0); });
  assert.ok(await ev(() => game.player.pos.y >= 55.8), 'The player walked to the upper landing.');
  await screenshot('vez-schody-ochoz');
  await wait(() => game.offers.some(o => o.label.includes('287')));
  await key('KeyE');
  await wait(() => game.places.inViewpoint && !game.fading);
  assert.ok(await ev(() => game.camera.position.y - game.player.pos.y > 50), 'The camera moved outside to gallery height.');
  await screenshot('vez-vyhled');
  await key('KeyE');
  await wait(() => !game.places.inViewpoint && !game.fading);
  assert.ok(await ev(() => game.outdoors && game.player.mode === 'foot'));
  await outdoor();

  const position = await ev(() => [game.player.pos.x, game.player.pos.z]);
  assert.ok(Math.hypot(position[0] - towerDoor[0], position[1] - towerDoor[1]) < 3, 'Descending returns the player to the original entrance.');
  assert.equal(await ev(() => game.economy.money), startingMoney - 650, 'Returning must not charge the ticket again.');
  assert.deepEqual(errors, []);
  console.log('Cathedral, 287 steps, gallery and return: no console errors.');
  }
} finally {
  await browser.close();
}
