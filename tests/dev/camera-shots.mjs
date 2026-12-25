// Krátké záběry a odezva kamery ve hře: nástup do tramvaje, přeskočení, výstup, doskok, náraz a omezený pohyb.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/camera-shots.mjs [výstup]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv[2] ?? 'test-results/camera-shots';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  const url = gameUrl();
  url.searchParams.set('quality', 'low'); url.searchParams.set('shots', '1');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await startGame(page);
  await clearWeather(page);
  const at = toLocal(50.0815, 14.4145);
  await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), at);
  await page.waitForFunction(([x, z]) => { const g = window.game; return !g.world.missingAround(x, z).missing && !g.world.pendingApply; }, at, { timeout: 180_000 * T });
  const { shots, ...result } = await page.evaluate(async () => {
    const g = window.game, rig = g.rig, shots = {}, dt = 1 / 30;
    await g.waitSim(1);
    g.renderer.setAnimationLoop(null);
    const step = (seconds, each) => { for (let i = 0; i < Math.round(seconds / dt); i++) { g.frame(performance.now(), dt); each?.(); } };
    const snap = name => { shots[name] = g.renderer.domElement.toDataURL('image/jpeg', 0.88).split(',')[1]; };
    const near = () => g.transitSys.cars.filter(c => c.kind === 'tram' && c.mesh.visible && !g.transitSys.riding)
      .sort((a, b) => a.mesh.position.distanceTo(g.player.pos) - b.mesh.position.distanceTo(g.player.pos));
    // nástup i výstup: záběr se bez volného místa pro kameru nespustí, proto zkusit další tramvaj
    const r = { tried: 0, board: false, arrive: false };
    for (const boarded of near().slice(0, 12)) {
      r.tried++;
      rig.shotAt.clear(); // pauza mezi záběry platí pro hráče, ne pro další pokus testu
      g.transitSys.board(boarded); step(dt);
      if (!rig.shotActive) { g.transitSys.exit(boarded); step(0.5); continue; }
      r.board = true;
      step(0.8); snap('nastup');
      r.outside = !rig.firstPerson;
      g.input.press('KeyQ'); step(dt);
      r.skipped = !rig.shotActive;
      step(0.3); snap('sedadlo');
      r.seat = rig.firstPerson;
      boarded.speed = 0; g.transitSys.exit(boarded); step(dt);
      r.exitMode = g.player.mode; r.arrive = rig.shotActive;
      // kdo chodí v první osobě, vidí v záběru celou postavu, ne jen nohy
      rig.firstPerson = true;
      step(0.7); snap('vystup');
      r.wholeBody = !rig.shotActive || !g.player.avatar.firstPerson;
      step(1.2); r.arriveEnd = !rig.shotActive; r.eyesBack = g.player.avatar.firstPerson; snap('po-zaberu');
      rig.firstPerson = false;
      if (r.arrive) break;
    }
    // doskok: kamera klesne a vrátí se
    // po záběru se rameno teprve vrací na plnou délku, výchozí výška se měří až ustálená
    for (let i = 0; i < 40 && rig.arm.arm < rig.distance - 0.01; i++) step(0.5);
    r.arm = rig.arm.arm; step(1);
    const calm = g.camera.position.y - g.player.pos.y;
    let low = 0;
    g.player.pos.y += 3; g.player.vel.set(0, 0, 0); g.player.onGround = false; g.player.moveState = 'fall';
    step(2.5, () => { if (g.player.onGround) low = Math.max(low, rig.shake.dip); });
    r.dip = low; r.dipRest = rig.shake.dip; r.settled = Math.abs(g.camera.position.y - g.player.pos.y - calm);
    // náraz: odezva v tomtéž snímku, síla podle rychlosti
    const car = g.vehicles.vehicles.find(v => v.kind === 'car' || v.kind === 'taxi');
    g.vehicles.enter(car); step(1);
    const crash = speed => {
      g.vehicles.impact(car, speed, 0.5);
      const first = rig.shake.trauma; step(1);
      return [first, rig.shake.trauma];
    };
    r.slow = crash(5); r.fast = crash(15);
    g.settings.reducedMotion = true; step(dt);
    g.vehicles.impact(car, 15, 0.5); step(dt);
    r.calmTrauma = rig.shake.trauma; r.calmFov = rig.fovBoost;
    return { ...r, shots };
  });
  for (const [name, image] of Object.entries(shots)) writeFileSync(`${out}/${name}.jpg`, Buffer.from(image, 'base64'));
  console.log(JSON.stringify(result, null, 1));
  assert.ok(result.board, 'záběr při nástupu se nespustil u žádné tramvaje');
  assert.ok(result.outside, 'záběr při nástupu není zvenku');
  assert.ok(result.skipped, 'stisk záběr nepřeskočil');
  assert.ok(result.seat, 'po záběru není pohled ze sedadla');
  assert.equal(result.exitMode, 'foot');
  assert.ok(result.arriveEnd, 'záběr po výstupu neskončil');
  assert.ok(result.arrive && result.wholeBody && result.eyesBack, 'záběr v první osobě ukazuje celou postavu a vrátí pohled z očí');
  assert.ok(result.arm > 5.9, 'rameno se po záběru nevrátilo');
  assert.ok(result.dip > 0.03 && result.dipRest === 0 && result.settled < 0.05, 'dosednutí kamery');
  assert.ok(result.slow[0] > 0 && result.fast[0] > result.slow[0] * 2 && result.fast[1] === 0, 'otřes podle rychlosti');
  assert.deepEqual([result.calmTrauma, result.calmFov], [0, 0], 'omezený pohyb');
  assert.deepEqual(errors, []);
  console.log('Záběry a odezva kamery v pořádku.');
} finally { await browser.close(); }
