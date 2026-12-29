// Dispečink taxi (#198): výběr zakázky v telefonu, rodina se zavazadly nastoupí, jede a vystoupí. Snímky do SHOT_DIR.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';
import { hudOverlaps } from '../lib/hud-overlap.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/taxi-dispatch';
mkdirSync(out, { recursive: true });
const quality = process.env.QUALITY ?? 'medium', blind = quality === 'ultra';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15, 10]);
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await startGame(page, { buttonTimeout: 240000 });
  await giveTaxiPermit(page);
  await checkRenderer(page);
  if (blind) await setBlind(page, true);
  const wait = fn => page.waitForFunction(fn, null, { timeout: blind ? 600000 : 120000 });
  await wait(() => window.game.vehicles.vehicles.some(v => v.kind === 'taxi'));
  await page.evaluate(async () => {
    const g = window.game;
    await g.roads.ready;
    g.city.weather.force('clear', 999, true);
    const taxi = g.vehicles.vehicles.find(v => v.kind === 'taxi' && !v.queueOnly);
    const edge = g.roads.graph.nearest(taxi.pos.x + 120, taxi.pos.z, 'car', 300);
    taxi.pos.set(edge.x, g.collision.groundAt(edge.x, edge.z).y, edge.z);
    g.taxi.rndReal = g.taxi.rnd;
    g.taxi.rnd = () => 0.6; // rodina
    g.vehicles.enter(taxi);
  });
  await wait(() => window.game.taxi.dispatch.length >= 2);
  await page.evaluate(() => { const g = window.game; g.taxi.rnd = g.taxi.rndReal; g.phone.toggle(true); });
  await page.locator('#phone [data-a=mission-work]').click();
  const rows = page.locator('#phone [data-a="jobs:take"]');
  assert.ok(await rows.count() >= 2, 'dispečink nabízí víc zakázek');
  assert.match(await page.locator('#phone').innerText(), /Rodina se zavazadly/);
  await fullShot(page, `${out}/${quality}-telefon.jpg`, blind);
  await rows.first().click({ timeout: 240000 });
  await wait(() => window.game.taxi.customer && window.game.taxi.party.length === 2 && window.game.taxi.luggage.visible && !window.game.phone.open);
  const jump = (target) => page.evaluate((target) => {
    const g = window.game, v = g.vehicles.current, p = target === 'pickup' ? g.taxi.pickup : g.taxi.dest;
    v.speed = 0;
    if (target === 'pickup') g.taxi.placeParty(g.taxi.customer);
    const c = target === 'pickup' ? g.taxi.customer : { x: p.x, z: p.z }, r = g.roads.graph.nearest(c.x, c.z, 'car', 300);
    const d = Math.hypot(c.x - r.x, c.z - r.z) || 1, nx = (c.x - r.x) / d, nz = (c.z - r.z) / d;
    // pravým bokem k zákazníkovi, 2,4 m od něj (u cíle na ose vozovky)
    const x = target === 'pickup' ? c.x - nx * 2.4 : r.x, z = target === 'pickup' ? c.z - nz * 2.4 : r.z;
    v.pos.set(x, g.collision.groundAt(x, z).y, z);
    v.heading = Math.atan2(nz, -nx);
  }, target);
  // snímek z pevného místa ve směrech vozu: x doleva, y nahoru, z dopředu
  const shot = async (name, from, to, fov = 55) => {
    await page.evaluate(async ([from, to, fov]) => {
      const g = window.game, r = g.rig;
      r.updateReal ??= r.update;
      r.fovReal ??= g.camera.fov;
      const world = ([x, y, z]) => {
        const v = g.vehicles.current, s = Math.sin(v.heading), c = Math.cos(v.heading);
        return [v.pos.x + x * c + z * s, v.pos.y + y, v.pos.z - x * s + z * c];
      };
      r.update = () => { g.camera.position.set(...world(from)); g.camera.lookAt(...world(to)); g.camera.fov = fov; g.camera.updateProjectionMatrix(); };
      await g.waitSim(0.3);
    }, [from, to, fov]);
    await fullShot(page, `${out}/${quality}-${name}.jpg`, blind);
    await page.evaluate(() => { const g = window.game; g.rig.update = g.rig.updateReal; g.camera.fov = g.rig.fovReal; g.camera.updateProjectionMatrix(); });
  };
  await jump('pickup');
  await page.evaluate(() => { window.game.taxi.loading = 5; }); // čas na snímek před nástupem
  await shot('ridic-zezadu', [0, 1.9, -5.5], [0, 1, 0], 40);
  await shot('nastup-zepredu', [-4.6, 1.7, 4.2], [-1.6, 0.8, -0.6]);
  await shot('nastup-zezadu', [-4.4, 1.9, -5], [-1.6, 0.7, -0.4]);
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  assert.ok(await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current, s = Math.sin(v.heading), c = Math.cos(v.heading);
    return [g.taxi.customer, ...g.taxi.party.map(q => q.p)].every(p => (p.x - v.pos.x) * c - (p.z - v.pos.z) * s < 0);
  }), 'rodina nastupuje zprava od chodníku');
  await fullShot(page, `${out}/${quality}-zavazadla.jpg`, blind);
  assert.deepEqual(await hudOverlaps(page), [], 'nástup: panely se překrývají');
  await wait(() => !!window.game.taxi.dest);
  await waitForSim(page, 0.2, Math.max(30_000, (0.2) * 6000)); // cíl se mění až po kroku taxi, posadí se v dalším snímku
  const seated = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current;
    return { luggage: g.taxi.luggage.visible, near: [g.taxi.customer, ...g.taxi.party.map(q => q.p)].map(p => Math.hypot(p.x - v.pos.x, p.z - v.pos.z)) };
  });
  assert.equal(seated.luggage, false);
  assert.ok(seated.near.every(d => d < 1.2), `všichni sedí ve voze: ${seated.near}`);
  await fullShot(page, `${out}/${quality}-jizda.jpg`, blind);
  assert.deepEqual(await hudOverlaps(page), [], 'jízda: panely se překrývají');
  assert.ok(await page.evaluate(() => document.getElementById('first-start').hidden), 'při zakázce je nápověda prvního spuštění schovaná');
  await shot('uvnitr', [0, 1.22, 0.45], [0, 0.95, -0.9], 75);
  await shot('ve-voze-zboku', [-3.4, 1.5, 1.4], [0, 1, -0.5], 45);
  const money = await page.evaluate(() => window.game.economy.money);
  await page.evaluate(() => { window.game.taxi.stopBefore = window.game.taxi.dest; });
  await jump('dest');
  await wait(() => !window.game.missions.current);
  await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000));
  assert.ok(await page.evaluate(() => window.game.taxi.luggage.visible), 'kufry stojí na chodníku');
  await shot('vystup', [-4.6, 1.7, 3.2], [-1.6, 0.8, -1]);
  assert.deepEqual(await page.evaluate(before => { const g = window.game, s = g.taxi.duty.shift; return [s.rides, g.economy.money - before - s.tips]; }, money), [1, 0], 'jízda patří do směny, řidiči zůstane spropitné');
  // další jízda hned po výstupu: kufry předchozí rodiny nezůstanou na ulici
  const next = await page.evaluate(() => {
    const g = window.game, v = g.vehicles.current, lm = g.taxi.stopBefore;
    g.taxi.accept({ pickup: { x: v.pos.x + 60, z: v.pos.z }, stops: [lm], metres: 900, kind: 'plain' }, v);
    return { customer: !!g.taxi.customer, luggage: g.taxi.luggage.visible };
  });
  assert.deepEqual(next, { customer: true, luggage: false }, 'kufry zmizí s další zakázkou');
  await waitForSim(page, 7, Math.max(30_000, (7) * 6000));
  assert.deepEqual(await page.evaluate(() => [window.game.taxi.group.size, window.game.taxi.luggage.visible]), [1, false], 'z rodiny nikdo nezůstane');
  assert.deepEqual(errors, []);
  console.log('Dispečink: výběr v telefonu, rodina se zavazadly, výstup a výplata v pořádku.');
} finally { await browser.close(); }
