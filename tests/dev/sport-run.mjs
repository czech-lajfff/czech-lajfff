// Jediná ukázková trasa: tři neviditelné brány při běhu na Letenské pláni. Trasa patří jen testu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const url = gameUrl();
url.searchParams.set('quality', 'low');
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, reducedMotion: 'reduce' });
  await fixClock(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const boot = async () => {
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
    await startGame(page);
    await clearWeather(page);
  };
  const sim = (s) => page.evaluate(([s, timeout]) => Promise.race([
    window.game.waitSim(s),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Simulace se nerozběhla')), timeout)),
  ]), [s, 15_000 * T]);

  await page.goto(url.href);
  await checkRenderer(page);
  await boot();
  await sim(0.15);
  assert.equal(await page.evaluate(() => window.game.sport.current), null);
  const [x, z] = toLocal(50.0979, 14.4185);
  await page.evaluate(([x, z]) => window.game.player.spawn(x, z), [x, z]);
  await page.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 80), [x, z], { timeout: 30_000 * T });
  const route = await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, Math.PI / 2);
    g.rig.follow = false;
    g.rig.yaw = 0;
    return {
      id: 'letna-test', discipline: 'beh-test', maxStep: 3,
      gates: [2, 5, 8].map(dx => {
        const y = g.collision.groundAt(x + dx, z, g.player.pos.y).y;
        return { a: { x: x + dx, z: z + 2 }, b: { x: x + dx, z: z - 2 }, minY: y - 0.5, maxY: y + 1 };
      }),
    };
  }, [x, z]);
  const arm = (route) => page.evaluate(route => window.game.sport.start(route), route);
  const snapshot = () => page.evaluate(() => {
    const { sport, economy } = window.game;
    return { run: sport.current, records: sport.serialize(), money: economy.money };
  });
  assert.equal(await arm(route), true);
  const initial = await snapshot();
  await page.evaluate(() => {
    const { sport } = window.game;
    sport.trick('test', 20);
    sport.land(true);
  });
  // Neoznačený skok musí zachytit i samotný limit vzdálenosti.
  await page.evaluate(() => { window.game.player.pos.x += 10; });
  await sim(0.1);
  const interrupted = await snapshot();
  assert.deepEqual(interrupted.run, { state: 'failed', reason: 'teleport' });
  assert.deepEqual(interrupted.records, initial.records);
  assert.equal(interrupted.money, initial.money);

  // Spawn o 2,5 m je pod limitem 3 m, ale bez přerušení by splnil jedinou bránu a uložil rekord.
  assert.equal(await page.evaluate(([x, z, route]) => {
    const g = window.game;
    g.player.spawn(x, z);
    if (!g.sport.start({ ...route, id: 'kratky-test', gates: route.gates.slice(0, 1) })) return false;
    g.player.spawn(x + 2.5, z);
    return true;
  }, [x, z, route]), true);
  await sim(0.1);
  const shortSpawn = await snapshot();
  assert.deepEqual(shortSpawn.run, { state: 'failed', reason: 'teleport' });
  assert.deepEqual(shortSpawn.records, initial.records);
  assert.equal(shortSpawn.money, initial.money);

  assert.equal(await page.evaluate(([x, z, route]) => {
    const g = window.game;
    g.player.spawn(x, z, Math.PI / 2);
    g.player.godMode = true;
    const rejected = !g.sport.start(route);
    g.player.godMode = false;
    return rejected;
  }, [x, z, route]), true);
  assert.equal(await arm(route), true);
  await page.evaluate(() => {
    const g = window.game;
    return g.fade(() => { g.player.pos.x += 0.1; });
  });
  assert.deepEqual((await snapshot()).run, { state: 'failed', reason: 'teleport' });

  assert.equal(await arm(route), true);
  await page.evaluate(([x, z]) => window.game.interiors.enter('pub', 'Test', x, z, 7), [x, z]);
  await page.waitForFunction(() => !window.game.outdoors && !window.game.fading);
  assert.equal(await arm(route), false);
  assert.deepEqual((await snapshot()).run, { state: 'failed', reason: 'teleport' });
  await page.evaluate(() => window.game.interiors.exit());

  assert.equal(await arm(route), true);
  await page.evaluate(() => {
    const g = window.game;
    const bike = g.vehicles.vehicles.find(v => v.kind === 'ebike');
    bike.paid = true;
    g.vehicles.enter(bike);
  });
  await sim(0.1);
  assert.equal(await arm(route), false);
  const aboard = await snapshot();
  assert.deepEqual(aboard.run, { state: 'failed', reason: 'mode' });
  assert.deepEqual(aboard.records, initial.records);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.vehicles.tryExit();
    g.player.spawn(x, z, Math.PI / 2);
    g.rig.follow = false;
    g.rig.yaw = 0;
  }, [x, z]);

  assert.equal(await arm(route), true);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyA');
  try { await sim(2.6); } finally {
    await page.keyboard.up('KeyA');
    await page.keyboard.up('ShiftLeft');
  }
  const done = await snapshot();
  assert.equal(done.run.state, 'done', JSON.stringify(done.run));
  const { seconds } = done.run.result;
  assert.ok(seconds > 0 && seconds < 3, `čas ${seconds} s`);
  assert.deepEqual(done.records, { routeTimes: { 'letna-test': seconds }, disciplineScores: { 'beh-test': 0 }, routeGhosts: {} });
  assert.equal(await page.evaluate(() => window.game.save()), true);
  await page.reload({ waitUntil: 'load' });
  await boot();
  await sim(0.15);
  const restored = await snapshot();
  assert.equal(restored.run, null);
  assert.deepEqual(restored.records, done.records);
  assert.deepEqual(errors, []);
  console.log(`✓ Tři brány na Letné za ${seconds.toFixed(2)} s, teleport bez výsledku, blokace interiéru a vozidla, rekord po načtení, bez chyb v konzoli`);
} finally {
  await browser.close();
}
