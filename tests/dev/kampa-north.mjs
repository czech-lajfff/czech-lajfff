// OSM 28702005: po jednom startu z klidu už jen vstup do skutečného pohybu hry (#705).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { routes } from '../../tools/ipr-3d/kampa.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const { roads } = decodeTile(readFileSync('public/data/world/t_-2_0.bin'));
const points = id => Array.from(roads.find(r => r.id === id).p);
const crossing = [...points(487536674).slice(-4, -2), ...points(1446735349), ...points(1446735348).slice(2, 4)];
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(-936, 43);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.measurementStatus(-936, 43, 150).ready;
  }, null, { timeout: 60000 * T });

  const trips = await page.evaluate(async ({ road, crossing }) => {
    const { Polyline } = await import('/src/core/util.ts');
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const { player, collision, input, vehicles } = window.game;
    const { x, z, ux, uz, length, path } = road;
    const at = (s, n) => [x + ux * s - uz * n, z + uz * s + ux * n];
    const axis = new Polyline(path), a = axis.project(x, z).s;
    const route = [axis.sample(a - 8).slice(0, 2), ...Array.from(axis.cum).flatMap((s, i) =>
      s > a - 8 && s < a + length + 8 ? [path.slice(2 * i, 2 * i + 2)] : []), axis.sample(a + length + 8).slice(0, 2)];
    const walk = Array.from({ length: crossing.length / 2 }, (_, i) => crossing.slice(2 * i, 2 * i + 2));
    vehicles.wind.set(0, 0, 0);
    function travel(points, kind) {
      const line = new Polyline(points.flat()), [sx, sz, yaw] = line.sample(0);
      const water = kind === 'boat', foot = kind === 'foot';
      const start = collision.groundAt(sx, sz, water ? -Infinity : Infinity);
      if (start.water !== water || start.bridge) throw Error('Nevhodný start: ' + [sx, sz, kind]);
      const v = foot ? null : new Vehicle(kind, sx, sz, yaw, '#48484a');
      if (v) {
        vehicles.addVehicle(v);
        v.pos.set(sx, start.level, sz);
      } else {
        player.spawn(sx, sz, yaw);
        player.onGround = true;
        player.swimming = false;
      }
      const pos = (v ?? player).pos;
      let s = 0, step = 0, support = start.y, deck = 0;
      for (let i = 0; i < 500 && s < line.length - 0.15; i++) {
        const [tx, tz] = line.sample(s + (v ? 2 : 0.4)), y = pos.y;
        const yaw = Math.atan2(tx - pos.x, tz - pos.z);
        input.setVirtual('KeyW', Number(!v || v.speed < 4));
        if (v) {
          const angle = yaw - v.heading;
          const steer = Math.max(-1, Math.min(1, 4 * Math.atan2(Math.sin(angle), Math.cos(angle))));
          input.setVirtual('KeyA', Math.max(0, steer));
          input.setVirtual('KeyD', Math.max(0, -steer));
          vehicles.drive(v, 0.05);
          if (!vehicles.vehicles.includes(v)) throw Error('Potopení');
        } else player.update(0.05, yaw);
        const projected = line.project(pos.x, pos.z);
        if (projected.d > 0.5) throw Error('Mimo trasu: ' + kind);
        s = projected.s;
        const g = collision.groundAt(pos.x, pos.z, water ? -Infinity : pos.y);
        if (g.water !== water || (foot && player.swimming)) throw Error('Ztráta opory: ' + kind);
        if (g.bridge) deck++;
        if (!water) step = Math.max(step, Math.abs(y - pos.y), Math.abs(support - g.y));
        support = g.y;
      }
      for (const key of ['KeyW', 'KeyA', 'KeyD']) input.setVirtual(key, 0);
      if (v) vehicles.removeVehicle(v);
      return { kind, s, step, deck, ok: s >= line.length - 0.15 && step <= 0.12 && (water ? !deck : deck > 0) };
    }
    const both = (p, kind) => [travel(p, kind), travel([...p].reverse(), kind)];
    const offsets = [-0.75, 0.75].flatMap(n => {
      const p = [at(-8, n), at(length + 8, n)];
      return [...both(p, 'foot'), ...both(p, 'car')];
    });
    // Jen zachování vodního přístupu. Dřívější průnik modelu s deskou tím není opraven.
    return [...both(route, 'foot'), ...both(route, 'car'), ...both(walk, 'foot'), ...offsets,
      ...both([at(length / 2, -8.55), at(length / 2, 8.55)], 'boat')];
  }, { road: routes().find(r => r.id === 28702005), crossing });
  console.table(trips);
  assert.ok(trips.every(t => t.ok));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
