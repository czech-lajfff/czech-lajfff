// End-to-end BMX: real keyboard input, OSM site rules, trick score/clean landing, lap record and ragdoll bail.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.env.BMX_OUT ?? 'test-results/bmx';
mkdirSync(out, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'low');
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 650 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30_000 * T });

  const start = await page.evaluate(async () => {
    const [{ anchor }, { PUMP_TRACK }] = await Promise.all([
      import('/src/world/skatepark.ts'), import('/src/world/bmxCourse.ts'),
    ]);
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 12 * 3600;
    const x = anchor[0] + PUMP_TRACK.x + PUMP_TRACK.rx - 0.55;
    const z = anchor[1] + PUMP_TRACK.z - 0.55;
    g.player.spawn(x, z, 0);
    g.rig.yaw = 0; g.rig.follow = true;
    window.__bmxNotes = [];
    const notify = g.hud.notify.bind(g.hud);
    g.hud.notify = (message, ...args) => { window.__bmxNotes.push(String(message)); return notify(message, ...args); };
    return [x, z];
  });
  await page.waitForFunction(([x, z]) => {
    const g = window.game;
    return g.player.onGround && g.world.isAreaLoaded(x, z, 90) && !!g.collision.sportSurface && !!g.scene.getObjectByName('bmx-course');
  }, start, { timeout: 90_000 * T, polling: 100 });

  // Official operating rules are reflected in the offer: wet conditions do not start a BMX session.
  await page.evaluate(() => {
    const g = window.game;
    g.city.weather.force('rain', 12, true); g.city.weather.wet = 0.8;
  });
  // jediný stisk; když hláška nepřijde, vypíše se stav, ve kterém ho simulace zpracovala
  await page.evaluate(() => {
    const g = window.game, p = g.player, update = g.bmx.update;
    window.__bmxPress = [];
    g.bmx.update = (dt) => {
      const pressed = g.input.pressed('KeyN'), notes = window.__bmxNotes.length, result = update.call(g.bmx, dt);
      if (pressed) { const w = g.city.weather; window.__bmxPress.push({ result, notes: window.__bmxNotes.slice(notes), site: g.bmx.atSite, ground: p.onGround, mode: p.mode, travel: g.canTravel, ragdoll: p.ragdollActive, swim: p.swimming, skate: p.skating,
        ui: g.input.uiOpen, hour: g.time.hours, wet: w.wet, rain: w.p.rain, snow: w.p.snow, cover: w.snowCover, pos: p.pos.toArray() }); }
      return result;
    };
    g.input.press('KeyN');
  });
  try { await page.waitForFunction(() => window.__bmxNotes.some(s => /mok|wet/i.test(s)), null, { timeout: 15_000 * T }); }
  catch (e) {
    console.log('stisk N:', JSON.stringify(await page.evaluate(() => ({ stisky: window.__bmxPress, hlasky: window.__bmxNotes, ui: window.game.input.uiOpen, pauza: window.game.paused, sim: window.game.simTime, jede: window.game.bmx.riding }))));
    throw e;
  }
  assert.equal(await page.evaluate(() => window.game.bmx.riding), false, 'mokré sportoviště nesmí pustit BMX');

  await page.evaluate(() => {
    const g = window.game, w = g.city.weather;
    w.force('clear', 999, true); w.wet = 0; w.snowCover = 0;
    g.time.seconds = 12 * 3600;
  });
  await page.keyboard.press('n');
  await page.waitForFunction(() => window.game.bmx.riding && window.game.sport.current?.state === 'active', null, { timeout: 15_000 * T });
  assert.equal(await page.evaluate(() => window.game.scene.getObjectByName('bmx-bike')?.visible), true);

  // Pedal to real speed, keep a wheelie, then hop with a barspin and bank the combo on landing.
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.game.bmx.motion?.speed > 2.5, null, { timeout: 20_000 * T, polling: 100 });
  await page.keyboard.up('w');
  const scoreBefore = await page.evaluate(() => window.game.sport.current.score);
  await page.keyboard.down('r');
  await page.waitForFunction(() => window.game.sport.current?.state === 'active'
    && window.game.sport.current.combo?.lastTrick === 'bmx_wheelie', null, { timeout: 15_000 * T, polling: 100 });
  await page.keyboard.up('r');
  await page.waitForFunction((before) => window.game.sport.current?.state === 'active'
    && !window.game.sport.current.combo && window.game.sport.current.score > before, scoreBefore,
  { timeout: 15_000 * T, polling: 100 });

  const comboScore = await page.evaluate(() => window.game.sport.current.score);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.game.bmx.motion?.phase === 'air', null, { timeout: 10_000 * T, polling: 100 });
  await page.keyboard.press('x');
  await page.waitForFunction(() => window.game.sport.current?.state === 'active'
    && window.game.sport.current.combo?.lastTrick === 'bmx_barspin', null, { timeout: 10_000 * T, polling: 100 });
  await page.waitForFunction((before) => window.game.sport.current?.state === 'active'
    && !window.game.sport.current.combo && window.game.sport.current.score > before, comboScore,
  { timeout: 15_000 * T, polling: 100 });

  // Save an after shot with the real bike, pumptrack and half-pipe in view.
  const screenshot = process.env.BMX_SCREENSHOT;
  if (screenshot) {
    mkdirSync(dirname(screenshot), { recursive: true });
    await page.evaluate(() => {
      const g = window.game;
      g.rig.follow = false;
      g.rig.update = () => {
        const p = g.player.pos;
        g.camera.position.set(p.x + 7, p.y + 4, p.z + 7);
        g.camera.lookAt(p.x, p.y + 0.55, p.z);
      };
      document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: screenshot });
  }

  // Finish the remaining real pumptrack gates in small, non-teleporting samples. Game is paused so no other input
  // can move the player; sportRun itself still validates direction, height, order and maximum step.
  const lap = await page.evaluate(() => {
    const g = window.game;
    g.paused = true;
    const route = g.sport.current.route;
    let result = null;
    const moveTo = (target) => {
      const from = g.player.pos.clone();
      const count = Math.max(1, Math.ceil(from.distanceTo(target) / 0.7));
      for (let i = 1; i <= count; i++) {
        g.player.pos.lerpVectors(from, target, i / count);
        g.simTime += 1 / 60;
        const done = g.sport.update();
        if (done) result = done;
        if (g.sport.current?.state !== 'active') return;
      }
    };
    for (let i = g.sport.current.nextGate; i < route.gates.length; i++) {
      if (g.sport.current?.state !== 'active') break;
      const gate = route.gates[i], dx = gate.b.x - gate.a.x, dz = gate.b.z - gate.a.z;
      const len = Math.hypot(dx, dz), nx = -dz / len, nz = dx / len;
      const x = (gate.a.x + gate.b.x) / 2, z = (gate.a.z + gate.b.z) / 2, y = gate.minY + 0.3;
      moveTo({ x: x - nx, y, z: z - nz });
      moveTo({ x: x + nx, y, z: z + nz });
    }
    if (g.bmx.motion) {
      g.bmx.motion.x = g.player.pos.x; g.bmx.motion.y = g.player.pos.y;
      g.bmx.motion.z = g.player.pos.z; g.bmx.motion.h = g.player.heading;
    }
    return { result, run: g.sport.current, records: g.sport.serialize(), pos: g.player.pos.toArray() };
  });
  assert.equal(lap.run.state, 'done', JSON.stringify(lap.run));
  assert.ok(lap.result.seconds > 0 && lap.result.score > 0, JSON.stringify(lap.result));
  assert.equal(lap.records.routeTimes['bmx-prazacka'], lap.result.seconds);
  assert.equal(lap.records.disciplineScores.bmx, lap.result.score);

  // Begin the next lap, make a hard landing, and verify that the normal bike-impact/ragdoll path takes over.
  await page.evaluate(async () => {
    const g = window.game;
    if (!g.physics.ready) await g.physics.loadAfterFrame();
    if (g.bmx.motion) g.bmx.nextLap();
    g.paused = false;
    const m = g.bmx.motion;
    m.phase = 'air'; m.x = g.player.pos.x; m.z = g.player.pos.z;
    m.y = g.player.pos.y + 0.08; m.vy = -8; m.speed = 4;
  });
  await page.waitForFunction(() => window.game.player.ragdollActive, null, { timeout: 15_000 * T, polling: 100 });
  await page.waitForFunction(() => !window.game.player.ragdollActive, null, { timeout: 20_000 * T, polling: 100 });
  assert.equal(await page.evaluate(() => window.game.bmx.riding), false);
  assert.equal(await page.evaluate(() => window.game.save()), true);

  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30_000 * T });
  const restored = await page.evaluate(() => ({ records: window.game.sport.serialize(), run: window.game.sport.current }));
  assert.deepEqual(restored.records, lap.records);
  assert.equal(restored.run, null);
  assert.deepEqual(errors, []);
  console.log(`✓ BMX: veřejné hodiny a mokro, šlapání, jízda po zadním, barspin, čisté kombo (${lap.result.score} bodů), okruh, uložený rekord a ragdoll; bez chyb v konzoli`);
} finally {
  await browser.close();
}
