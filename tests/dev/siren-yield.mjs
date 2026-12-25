// Auta uhýbají hráčově sanitce: stejná auta v provozu bez sirény a se sirénou, úhyb do strany a snímek.
// GAME_URL=http://localhost:5174/ node tests/dev/siren-yield.mjs [složka snímků]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const dir = process.argv[2] ?? 'test-results/sirena';
mkdirSync(dir, { recursive: true });
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  const result = await page.evaluate(async ([x, z]) => {
    const g = window.game, render = g.view.render.bind(g.view), { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const T = g.roads.traffic, wait = () => new Promise(r => setTimeout(r, 0));
    g.time.paused = true; g.time.seconds = 13 * 3600;
    // Každý dvacátý krok se kreslí: jinak se změny bloků města hromadí a jejich nahrání najednou zabere gigabajty.
    let steps = 0;
    g.view.render = (...args) => { if (++steps % 20 === 0) render(...args); };
    const step = async (n, each) => { for (let i = 0; i < n; i++) { each?.(); g.stepFrame(1000 / 30); if (i % 10 === 9) await wait(); } };
    const road = g.roads.graph.nearest(x, z, 'car', 200), v = new Vehicle('ambulance', road.x, road.z, 0, '#ced2d3', true, 'ambulance');
    v.paid = true; g.vehicles.addVehicle(v); g.vehicles.enter(v);
    v.pos.set(road.x, g.collision.groundAt(road.x, road.z).y, road.z);
    for (let i = 0; i < 300 && g.world.missingAround(v.pos.x, v.pos.z).missing; i++) { await step(3); await new Promise(r => setTimeout(r, 100)); }
    await step(600);
    const follow = c => () => {
      v.heading = c.h; v.speed = c.v;
      const px = c.x - 14 * Math.sin(c.h), pz = c.z - 14 * Math.cos(c.h);
      v.pos.set(px, g.collision.groundAt(px, pz).y, pz);
    };
    const rows = [], used = new Set();
    for (const siren of [false, true]) for (let n = 0; n < 5; n++) {
      const c = T.cars.filter(o => !o.siren && !o.izs && o.v > 3 && !used.has(o)).sort((a, q) => Math.hypot(a.x - road.x, a.z - road.z) - Math.hypot(q.x - road.x, q.z - road.z))[0];
      if (!c) { v.siren = v.beacons = false; await step(150); continue; }
      used.add(c);
      v.beacons = v.siren = siren;
      let max = 0, slow = Infinity; const v0 = c.v, f = follow(c);
      await step(120, () => { if (!T.cars.includes(c)) return; f(); max = Math.max(max, Math.abs(c.latYield)); slow = Math.min(slow, c.v); });
      rows.push({ siren, yield: +max.toFixed(2), from: +v0.toFixed(1), slow: +slow.toFixed(1) });
      if (siren && max > 0.5 && !window.yielded) {
        window.yielded = true;
        g.rig.update = () => {
          const s = Math.sin(v.heading), k = Math.cos(v.heading);
          g.camera.position.set(v.pos.x - 9 * s, v.pos.y + 5, v.pos.z - 9 * k);
          g.camera.lookAt(v.pos.x + 16 * s, v.pos.y, v.pos.z + 16 * k);
        };
        break;
      }
    }
    g.view.render = render; g.stepFrame(33);
    return rows;
  }, toLocal(50.0757, 14.4405));
  await page.screenshot({ path: `${dir}/uhybani.jpg` });
  console.table(result);
  const best = on => Math.max(0, ...result.filter(r => r.siren === on).map(r => r.yield));
  assert.ok(result.some(r => !r.siren) && result.some(r => r.siren), 'V provozu nebylo jedoucí auto k porovnání');
  assert.equal(best(false), 0, 'Auta uhýbají i bez sirény');
  assert.ok(best(true) > 0.5, 'Auta sanitce se sirénou neuhnula');
  assert.deepEqual(errors, []);
} finally { await b.close(); }
