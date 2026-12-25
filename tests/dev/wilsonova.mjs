// Průjezd s herní kolizí a běžným řízením. Bez ručního posunu auta za jízdy.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.started);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(1170, -100);
  });
  await page.waitForFunction(() => !window.game.world.missingAround(1170, -100).missing, null, { timeout: 120000 });
  const results = await page.evaluate(async () => {
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const { Polyline, angleDiff } = await import('/src/core/util.ts');
    const { player, vehicles, collision, input, world } = window.game;
    vehicles.grip = 1;
    vehicles.wind.set(0, 0, 0);
    const line = id => Array.from(world.base.bridges.find(r => r.id === id).p).slice(2);
    function drive(name, coords, below = false) {
      const track = new Polyline(coords);
      const [x, z, yaw] = track.sample(0);
      player.spawn(x, z, yaw);
      const car = new Vehicle('car', x, z, yaw, '#464646');
      car.paid = true;
      vehicles.addVehicle(car);
      vehicles.enter(car);
      const p = car.pos;
      let y = p.y, step = 0, error = 0, done = false, wrong = false;
      for (let k = 0; k < 3000 && vehicles.current === car; k++) {
        const { s, d } = track.project(p.x, p.z);
        error = Math.max(error, d);
        if (s >= track.length - 0.5) { done = true; break; }
        const [tx, tz] = track.sample(s + 4);
        const steer = angleDiff(car.heading, Math.atan2(tx - p.x, tz - p.z)) * 1.5;
        input.setVirtual('KeyW', car.speed < 8 ? 1 : 0);
        input.setVirtual('KeyA', steer);
        input.setVirtual('KeyD', -steer);
        vehicles.drive(car, 0.05);
        const ground = collision.groundAt(p.x, p.z, p.y);
        if (ground.water || (below ? ground.bridge : p.z > -292 && p.z < 69 && !ground.bridge)) wrong = true;
        step = Math.max(step, Math.abs(p.y - y));
        y = p.y;
      }
      for (const key of ['KeyW', 'KeyA', 'KeyD']) input.setVirtual(key, 0);
      vehicles.current = null;
      vehicles.removeVehicle(car);
      player.mode = 'foot';
      return { name, done, wrong, step, error, x: p.x, z: p.z };
    }
    // Severní styk z = −292, ještě před budovami mimo řešený úsek.
    const south = [1171.5, -296, 1172.7, -259.3, ...line(172903309)];
    const north = [...line(121243388).slice(0, 6), 1180.5, -296];
    const exit = [...south, ...line(1509478252), ...line(22756842), ...line(121249693)];
    return [
      drive('jih', [...south, ...line(172903308), 1044.6, 302.4]),
      drive('sever', [1051.6, 309.3, 1067, 281.4, ...line(8102866), ...north]),
      drive('výjezd přímo', [...exit, ...line(25921457), 1141.4, 78.8, 1140.3, 84.4]),
      drive('výjezd vpravo', [...exit, ...line(1059173638), 1136.2, 73.3, 1132.8, 77.2]),
      drive('nájezd', [1175.8, 95.5, 1173.3, 88, 1172.7, 78.9, ...line(121243376),
        ...line(25921458), ...line(1059315286), ...line(121243383), ...north]),
      drive('Na Poříčí', [1143.7, -354.8, 1163.5, -363.3, 1186.2, -373.4, 1195.1, -377.6], true),
      drive('Na Florenci', [1191, -233.2, 1175.1, -233.2, 1166.3, -235.2, 1161.2, -239, 1158.9, -244.5], true),
      drive('Křižíkova', [1141, -221.9, 1155.2, -222.7, 1167.5, -226.6, 1186.9, -233.3, 1205, -239], true),
      drive('U Horské brány', [1129.7, 21.7, 1151.7, 21.8, 1184.1, 22.6, 1186, 22.7], true),
      drive('spojka U Bulhara', [1137.7, 173.3, 1134.8, 166.3, 1132.3, 162.5,
        1128.6, 159.5, 1124, 157.4, 1119, 156.6, 1113, 158.9, 1107.6, 163.6], true),
      drive('Seifertova', [1188.7, 113.1, 1179.6, 111.2, 1168.7, 106.6, 1154.5, 100.5, 1140.4, 94.7, 1128, 90], true),
    ];
  });
  console.table(results);
  assert.deepEqual(errors, []);
  for (const r of results) assert.ok(r.done && !r.wrong && r.step < 0.15 && r.error < 1, r.name);
} finally {
  await browser.close();
}
