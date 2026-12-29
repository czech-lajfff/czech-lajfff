// Svoz v roli řidiče: posádka vystoupí, nádobu přistaví, vyklopí, vrátí a nastoupí; odjezd bez ní práci přeruší.
// GAME_URL=http://localhost:5174/ node tests/dev/waste-crew.mjs [složka snímků]; přejezdy zkracujeme přemístěním vozu.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const dir = process.argv[2] ?? 'test-results/svoz';
mkdirSync(dir, { recursive: true });
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph && window.game.canTravel, null, { timeout: 180000 });
  await page.evaluate(() => {
    const g = window.game;
    if (g.paused) g.setPaused(false);
    g.time.paused = true; g.time.seconds = 13 * 3600;
    g.player.spawn(-174.3, -10.1);
    g.waste.act('ap:waste:role:driver');
    if (!g.waste.start(false)) throw Error('Směna řidiče nezačala');
    g.vehicles.enter(g.waste.shift.truck);
    /** Zastaví u stanoviště po směru ulice. */
    window.arrive = async () => {
      const { truck: v, route, index } = g.waste.shift, d = route[index].drive, p = g.roads.graph.pointAt(d.edge, d.s);
      v.pos.set(d.x, g.collision.groundAt(d.x, d.z, Infinity).y, d.z); v.heading = p.h; v.speed = 0;
      await g.waitSim(0.3);
    };
    window.task = async (name, seconds) => {
      for (let t = 0; t < seconds && g.waste.shift?.crew.task !== name; t += 0.2) await g.waitSim(0.2);
      if (g.waste.shift?.crew.task !== name) throw Error(`Posádka nedošla ke kroku ${name}, je u ${g.waste.shift?.crew.task}`);
    };
    window.look = () => {
      const s = g.waste.shift, v = s.truck, stop = s.route[s.index], side = Math.sign((stop.x - v.pos.x) * Math.cos(v.heading) - (stop.z - v.pos.z) * Math.sin(v.heading)) || 1;
      g.rig.update = () => {
        const sn = Math.sin(v.heading), c = Math.cos(v.heading), a = -9.5, b = -side * 1.5;
        g.camera.position.set(v.pos.x + a * sn + b * c, v.pos.y + 2.6, v.pos.z + a * c - b * sn);
        g.camera.lookAt(v.pos.x - 3 * sn + side * c, v.pos.y + 1, v.pos.z - 3 * c - side * sn);
      };
      g.player.setVisible?.(false);
    };
  });
  const total = await page.evaluate(() => window.game.waste.shift.route.length);
  // Odjezd bez posádky vrátí nádobu na stanoviště a nic nezapočítá.
  assert.deepEqual(await page.evaluate(async () => {
    const g = window.game, s = g.waste.shift;
    await window.arrive(); await window.task('roll', 40);
    for (let i = 0; i < 20; i++) { s.truck.speed = 4; await g.waitSim(0.05); }
    s.truck.speed = 0;
    return { task: s.crew.task, emptied: s.emptied, index: s.index, bin: Math.hypot(s.bin.position.x - s.route[0].x, s.bin.position.z - s.route[0].z) < 0.01 };
  }), { task: 'cab', emptied: 0, index: 0, bin: true });
  await page.waitForFunction(() => window.game.player.avatar.duty === 'municipal');
  for (let i = 0; i < total; i++) {
    await page.evaluate(() => window.arrive());
    for (const [task, seconds] of [['out', 5], ['roll', 40], ['tip', 40], ['return', 20], ['in', 40]]) {
      await page.evaluate(([task, seconds]) => window.task(task, seconds), [task, seconds]);
      if (i === 0) {
        await page.evaluate(() => { window.look(); });
        await waitForSim(page, task === 'tip' ? 4.5 : 1.2, 60_000);
        await page.screenshot({ path: `${dir}/posadka-${task}.jpg` });
        await page.evaluate(() => { delete window.game.rig.update; });
      }
    }
    if (i < total - 1) await page.evaluate(() => window.task('cab', 40));
    console.log('Stanoviště', i + 1, 'z', total, 'obslouženo');
  }
  const end = await page.evaluate(async () => {
    const g = window.game;
    for (let t = 0; t < 40 && g.waste.shift; t += 0.2) await g.waitSim(0.2);
    return { shift: !!g.waste.shift, crew: !!g.scene.getObjectByName('waste-crew'), foot: g.player.mode, record: g.missions.ratings.waste?.completed, dialog: g.hud.dialogOpen };
  });
  assert.deepEqual(end, { shift: false, crew: false, foot: 'foot', record: 1, dialog: true });
  await page.waitForFunction(() => window.game.player.avatar.duty === null);
  assert.deepEqual(errors, []);
  console.log('Směna řidiče s posádkou bez chyb.');
} finally { await b.close(); }
