import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, describe, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser));
try {
  const page = await browser.newPage({ viewport: { width: 864, height: 486 } });
  page.on('pageerror', (e) => console.error(e.message));
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300000, timeout: 300000 });
  await page.waitForFunction(() => !!window.game.roads?.graph, null, { timeout: 90000 });

  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.player.spawn(5920, 2827, 0, 49);
  });
  await page.waitForFunction(() => !window.game.world.missingAround(5920, 2827).missing, null, { timeout: 180000 });
  await waitForSim(page, 0.25, Math.max(30_000, (0.25) * 6000));
  const result = await page.evaluate(measure);
  console.log(JSON.stringify(result));
  if (
    result.trips.some((t) => !t.done || t.wrong || t.step > 0.2 || t.gap < 0.5) ||
    result.trams.length !== 2 ||
    result.trams.some((t) => t.jump > 0.2 || t.min < 48 || !Number.isFinite(t.underMax) || t.underMax > 51 || t.lateral > 0.68 || t.hidden || t.error > 0.03)
  )
    process.exitCode = 1;
} finally {
  await browser.close();
}
async function measure() {
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const { Polyline, angleDiff } = await import('/src/core/util.ts');
  const { collision, vehicles, player, input, transitSys: sys } = window.game;
  // Stejný regulátor v obou verzích. Hráče ani vozidlo v průběhu trasy neposouváme.
  const trips = [],
    bodies = ['wasteTruck'];
  const roof = (x, y, z, h, spec, r) => {
    for (let i = -4; i <= 4; i++)
      for (let j = -2; j <= 2; j++) {
        const a = (i * spec.length) / 8,
          b = (j * spec.width) / 4;
        const X = x + a * Math.sin(h) + b * Math.cos(h),
          Z = z + a * Math.cos(h) - b * Math.sin(h);
        const bottom = collision.soffitAt(X, Z, y);
        if (bottom === undefined) continue;
        const gap = bottom - y - 3.5 - 0.056;
        if (gap < r.gap) {
          r.gap = gap;
          r.point = [X, Z, bottom, y];
        }
      }
  };
  vehicles.grip = 1;
  vehicles.wind.set(0, 0, 0);
  const dt = 0.05;
  function travel(name, kind, points, upper = false) {
    const track = new Polyline(points.flat());
    const [x, z, yaw] = track.sample(0);

    player.spawn(x, z, yaw, upper ? 56 : 49);
    const v =
      kind === 'foot'
        ? null
        : bodies.includes(kind)
          ? new Vehicle('van', x, z, yaw, '#dc842f', true, kind)
          : new Vehicle(kind, x, z, yaw, '#464646');
    if (v) {
      v.paid = true;
      vehicles.addVehicle(v);
      vehicles.enter(v);
      if (vehicles.current !== v) throw Error('Nepodařilo se nastoupit.');
    }
    const p = v?.pos ?? player.pos;
    const trip = {
      name,
      gap: 100,
      height: v ? 3.5 : undefined,
      done: false,
      step: 0,
      surface: 0,
      distance: 0,
      wrong: false,
      error: 0,
    };
    let floor = collision.groundAt(x, z, p.y).y;
    for (let k = 0; k < 3300; k++) {
      const { s, d } = track.project(p.x, p.z);
      trip.distance = s;
      trip.error = Math.max(trip.error, d);
      if (s >= track.length - 0.5) {
        trip.done = d < 1;
        break;
      }
      const [tx, tz] = track.sample(s + (v ? 4 : 1));
      const target = Math.atan2(tx - p.x, tz - p.z),
        before = p.y;
      input.setVirtual('KeyW', !v || v.speed < 8 ? 1 : 0);
      if (v) {
        const steer = angleDiff(v.heading, target) * 1.5;
        input.setVirtual('KeyA', steer);
        input.setVirtual('KeyD', -steer);
        vehicles.drive(v, dt);
        if (vehicles.current !== v) {
          trip.wrong = true;
          break;
        }
      } else player.update(dt, target);
      const ground = collision.groundAt(p.x, p.z, p.y);
      trip.step = Math.max(trip.step, Math.abs(p.y - before));
      const surface = ground.y;
      trip.surface = Math.max(trip.surface, Math.abs(surface - floor));
      floor = surface;
      if (v) roof(p.x, p.y, p.z, v.heading, v.carSpec, trip);
      if (ground.bridge !== upper || ground.water) trip.wrong = true;
      if (Math.abs(p.y - before) >= trip.step) trip.at = [p.x, p.z, before, p.y];
    }
    trip.finish = p.toArray();
    for (const key of ['KeyW', 'KeyA', 'KeyD']) input.setVirtual(key, 0);
    if (v && vehicles.current === v) {
      vehicles.current = null;
      vehicles.removeVehicle(v);
      player.mode = 'foot';
    }
    trips.push(trip);
  }

  // Dvě skutečné jednosměrky, rozměry svozu a kontrolní obálka výšky 3,50 m.
  travel('jih', 'wasteTruck', [
    [5929.8, 2780.1],
    [5925.7, 2801.9],
    [5915.5, 2847.2],
    [5913.7, 2855.6],
  ]);
  travel('sever', 'wasteTruck', [
    [5928.2, 2864.5],
    [5931.5, 2849.6],
    [5940.3, 2807.7],
    [5945.5, 2783.3],
  ]);
  travel('západ', 'foot', [
    [5919.1, 2796.7],
    [5917.5, 2804],
    [5908.3, 2846],
    [5906.1, 2859.6],
  ]);
  travel('východ', 'foot', [
    [5936.4, 2866.3],
    [5939.7, 2850.7],
    [5948.5, 2809.1],
    [5949.5, 2801.8],
  ]);
  for (const [id, x, z, X, Z] of [
    [1168934237, 5970.3, 2827.8, 5890, 2814.1],
    [1168934238, 5969.5, 2832, 5889.2, 2818.4],
    [1168934241, 5886.6, 2829.9, 5966.2, 2842.9],
    [1168934242, 5886.1, 2833.3, 5965.6, 2846.5],
    [1192961187, 5959.5, 2812.9, 5894.6, 2802.2],
  ]) {
    travel(
      String(id),
      'foot',
      [
        [x, z],
        [X, Z],
      ],
      true,
    );
  }
  const { contactHeight } = await import('/src/transit/tramWireHeight.ts');
  const trams = [];
  const camera = window.game.camera.position.set(5928, 51, 2827);
  sys.overhead.update(camera);
  const g = sys.overhead.wire.geometry,
    p = g.attributes.position;
  for (const dir of [-1, 1]) {
    const car = sys.cars.find((c) => {
      if (c.kind !== 'tram') return false;
      const t = c.line.track,
        a = t.project(5928, 2827);
      return a.d < 5 && Math.cos(t.sample(a.s)[2]) * dir > 0.85;
    });
    if (!car) continue;
    const track = car.line.track,
      mid = track.project(5928, 2827).s;
    const run = { dir, line: car.line.route.short, kind: car.tram, min: Infinity, max: -Infinity, underMax: -Infinity, jump: 0, error: 0, lateral: 0, hidden: 0 };
    let previous;
    for (let i = -72; i <= 72; i += 0.25) {
      car.s = mid + i + car.partLen / 2;
      sys.overhead.clock += 0.05;
      sys.place(car, camera);
      const { x, y, z } = car.mesh.position;
      if (!car.mesh.visible) run.hidden++;
      run.min = Math.min(run.min, y);
      if (z >= 2803 && z <= 2849) run.underMax = Math.max(run.underMax, y);
      run.max = Math.max(run.max, y);
      if (previous !== undefined) run.jump = Math.max(run.jump, Math.abs(y - previous));
      previous = y;
      // Průsečík drátu s příčnou lištou, u Ultra s oběma lištami.
      // Rovná část užšího smýkadla sahá 68 cm na obě strany od osy.
      const hx = Math.sin(car.mesh.rotation.y), hz = Math.cos(car.mesh.rotation.y);
      for (const offset of [0, -0.13, 0.13]) {
        let best = Infinity, gap = Infinity;
        for (let j = 0; j < g.drawRange.count; j += 2) {
          const dx = p.getX(j + 1) - p.getX(j), dz = p.getZ(j + 1) - p.getZ(j);
          const along = dx * hx + dz * hz;
          if (!along || along ** 2 < 0.7 * (dx ** 2 + dz ** 2)) continue;
          const t = ((x - p.getX(j)) * hx + (z - p.getZ(j)) * hz + offset) / along;
          if (t < 0 || t > 1) continue;
          const d = Math.abs((p.getX(j) + dx * t - x) * hz - (p.getZ(j) + dz * t - z) * hx);
          if (d >= best) continue;
          best = d;
          gap = p.getY(j) + (p.getY(j + 1) - p.getY(j)) * t - y - contactHeight(x, z) + (offset ? 0.003 : 0);
        }
        if (!Number.isFinite(gap)) throw Error('Chybí drát nad tramvají.');
        run.lateral = Math.max(run.lateral, best);
        if (Math.abs(gap) > run.error) {
          run.error = Math.abs(gap);
          run.at = [x, y, z, best, offset];
        }
      }
    }
    trams.push(run);
  }
  return { trips, trams };
}
