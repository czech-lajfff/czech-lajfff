// Průjezd Vinohrady (#991). Fyzika a kolize běží v běžné herní smyčce.
// npm run verify:browser -- narrow-streets (samostatně lze přidat --shots)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const STREETS = ['Anny Letenské', 'Římská', 'Blanická'];
const SHOTS = process.argv.includes('--shots');
const out = 'test-results/narrow-streets';
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('mode', 'real-life');
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started && window.game.roads.graph, null, { timeout: 240_000 * T });

  const route = await page.evaluate(async (streetNames) => {
    const game = window.game;
    const graph = game.roads.graph;
    const { EDGE, WAY } = await import('/src/data/roadCodec.mjs');
    const { Polyline, clamp } = await import('/src/core/util.ts');
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const { resolveCapsule } = await import('/src/vehicles/vehicleCollision.ts');
    const { ways, edges } = graph.d;
    const endpoint = (id, fromEnd) => {
      const way = ways.id.findIndex((value) => value === id);
      const edge = edges.way.findIndex((value, i) => value === way && edges.len[i] > 28);
      if (edge < 0) throw new Error(`Chybí úsek OSM ${id}`);
      const s = fromEnd ? edges.len[edge] - 18 : 18;
      return { edge, s, ...graph.pointAt(edge, s), dist: 0 };
    };
    const plan = graph.route(endpoint(24939883, true), endpoint(4415059, false), 'car');
    if (!plan) throw new Error('Silniční graf nemá trasu z Anny Letenské do Blanické');
    const names = [...new Set(plan.steps.map(({ edge }) => graph.nameOf(edge)))];
    if (JSON.stringify(names) !== JSON.stringify(streetNames)) {
      throw new Error(`Změnila se trasa v silničním grafu: ${names.join(', ')}`);
    }
    const path = new Polyline(plan.points);
    let at = 0;
    const sections = plan.steps.map((step) => {
      const way = edges.way[step.edge];
      if (!(edges.flags[step.edge] & (step.forward ? EDGE.CAR_F : EDGE.CAR_B)) || !(ways.flags[way] & WAY.AI)) {
        throw new Error(`Zakázaný průjezd na cestě OSM ${ways.id[way]}`);
      }
      at += Math.abs(step.s1 - step.s0);
      return { end: at, width: ways.w[way], name: graph.nameOf(step.edge) };
    });
    const bendStations = sections.filter(({ name }, i) => sections[i + 1] && sections[i + 1].name !== name)
      .map(({ end }) => end);
    const drivingLine = (spec) => {
      const count = Math.ceil(path.length);
      const offsets = Array.from({ length: count + 1 }, (_, i) => {
        const s = path.length * i / count;
        const [px, pz] = path.sample(s);
        const width = (sections.find(({ end }) => end >= s) ?? sections.at(-1)).width;
        const base = game.collision.groundAt(px, pz, Infinity).y + 0.5;
        const height = spec.height - 0.5;
        const segments = game.collision.vehicleSegmentsNear(px, pz, width, base, height);
        const circles = game.collision.vehicleObstaclesNear(px, pz, width, base, height);
        const { left, right } = crossSection(s, width, segments, circles);
        return (left + right) / 2;
      });
      const lanePoint = (s) => {
        const [px, pz, h] = path.sample(s);
        const i = Math.round(s * count / path.length);
        const window = offsets.slice(Math.max(0, i - 2), i + 3);
        const offset = clamp(window.reduce((sum, item) => sum + item, 0) / window.length, -1.15, 1.15);
        return [px + Math.cos(h) * offset, pz - Math.sin(h) * offset];
      };
      const radius = 1.15 * spec.wheelbase / Math.tan(spec.maxSteerAngleRad * 0.85);
      const bends = bendStations.map((s) => {
        const [, , h0] = path.sample(s - 10), [, , h1] = path.sample(s + 10);
        const turn = Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)));
        const setback = radius * Math.tan(turn / 2);
        const from = s - setback, to = s + setback;
        const [ax, az] = lanePoint(from), [bx, bz] = lanePoint(to);
        const arm = 4 / 3 * radius * Math.tan(turn / 4);
        return { from, to, start: [ax, az], end: [bx, bz],
          a: [ax + arm * Math.sin(h0), az + arm * Math.cos(h0)],
          b: [bx - arm * Math.sin(h1), bz - arm * Math.cos(h1)] };
      });
      const points = [];
      for (let i = 0; i <= count; i++) {
        const s = path.length * i / count;
        const bend = bends.find(({ from, to }) => s > from && s < to);
        if (!bend) { points.push(...lanePoint(s)); continue; }
        const t = (s - bend.from) / (bend.to - bend.from), u = 1 - t;
        for (const axis of [0, 1]) {
          points.push(u ** 3 * bend.start[axis] + 3 * u ** 2 * t * bend.a[axis]
            + 3 * u * t ** 2 * bend.b[axis] + t ** 3 * bend.end[axis]);
        }
      }
      return new Polyline(points);
    };

    const [x, z, heading] = path.sample(0);
    const [endX, endZ] = path.sample(path.length);
    game.time.seconds = 13 * 3600;
    game.time.paused = true;
    game.city.weather.force('clear', 48, true);
    game.player.spawn(x, z, heading);

    const pose = (vehicle) => ({
      x: vehicle.pos.x, z: vehicle.pos.z, heading: vehicle.heading,
      halfLength: vehicle.carSpec.capsuleHalf, radius: vehicle.carSpec.capsuleRadius,
      base: vehicle.pos.y + 0.5, height: vehicle.carSpec.height - 0.5,
    });
    const cross = (ax, az, bx, bz) => ax * bz - az * bx;
    // Šířka na příčném řezu osou vozovky se zmenší o stěny, zaparkované vozy a sloupky.
    const crossSection = (s, width, segments, circles) => {
      const [x, z, h] = path.sample(s);
      const nx = Math.cos(h), nz = -Math.sin(h);
      let left = -width / 2, right = width / 2;
      const limit = (a, b = a) => {
        if (b < 0) left = Math.max(left, b);
        else if (a > 0) right = Math.min(right, a);
        else left = right = 0;
      };
      for (const { ax, az, bx, bz } of segments) {
        const dx = bx - ax, dz = bz - az;
        const det = cross(nx, nz, dx, dz);
        if (Math.abs(det) < 1e-6) continue;
        const t = cross(ax - x, az - z, nx, nz) / det;
        if (t >= 0 && t <= 1) limit(cross(ax - x, az - z, dx, dz) / det);
      }
      for (const circle of circles) {
        const dx = circle.x - x, dz = circle.z - z;
        const chord = circle.radius ** 2 - cross(dx, dz, nx, nz) ** 2;
        if (chord < 0) continue;
        const mid = dx * nx + dz * nz, r = Math.sqrt(chord);
        limit(mid - r, mid + r);
      }
      return { left, right };
    };

    let car;
    let guide;
    let run;
    game.vehicles.onImpact.push((vehicle, speed, property, detail) => {
      if (vehicle === car && run) run.impact = { speed, property, location: detail?.location, normal: detail?.normal };
    });
    const control = (minus, plus, value) => {
      game.input.setVirtual(minus, Math.max(0, -value));
      game.input.setVirtual(plus, Math.max(0, value));
    };
    const stop = () => {
      control('KeyS', 'KeyW', 0);
      control('KeyD', 'KeyA', 0);
    };
    window.narrowStreets = {
      start(kind, body) {
        if (car) {
          stop();
          game.vehicles.current = null;
          car.occupied = false;
          game.vehicles.removeVehicle(car);
        }
        game.paused = false;
        game.player.mode = 'foot';
        car = new Vehicle(kind, x, z, heading, '#356a83', true, body);
        if (sections.some((section) => section.width < car.carSpec.capsuleRadius * 2)) {
          throw new Error(`Model ${body} je širší než vozovka`);
        }
        game.player.spawn(x, z, heading);
        game.vehicles.addVehicle(car);
        game.vehicles.enter(car);
        if (game.vehicles.current !== car) throw new Error(`Nelze nastoupit do ${body}`);
        guide = drivingLine(car.carSpec);
        run = { start: game.simTime, progress: 0, lastProgress: game.simTime, progressMark: 0,
          stall: 0, overlap: 0, narrowest: { width: Infinity }, parking: 0 };
      },
      async advance(until, freeze) {
        game.paused = false;
        const timeLimit = path.length / (10 / 3.6);
        while (game.simTime - run.start < Math.min(until, timeLimit)) {
          const s = guide.project(car.pos.x, car.pos.z).s;
          const lookahead = Math.max(3.5, 2 + Math.abs(car.speed) * 0.65);
          const [tx, tz] = guide.sample(s + lookahead);
          const error = Math.atan2(tx - car.pos.x, tz - car.pos.z) - car.heading;
          const wheelAngle = Math.atan2(2 * car.carSpec.wheelbase * Math.sin(error),
            Math.max(1, Math.hypot(tx - car.pos.x, tz - car.pos.z)));
          const steer = clamp(wheelAngle / car.carSpec.maxSteerAngleRad * (1 + Math.abs(car.speed) * 0.04), -1, 1);
          control('KeyD', 'KeyA', steer);
          control('KeyS', 'KeyW', clamp((3.9 - Math.abs(steer) - car.speed) * 1.4, -1, 1));
          await game.waitSim(0.001);

          const shape = pose(car);
          const reach = shape.halfLength + shape.radius + 3;
          const segments = game.collision.vehicleSegmentsNear(shape.x, shape.z, reach, shape.base, shape.height);
          const circles = game.collision.vehicleObstaclesNear(shape.x, shape.z, reach, shape.base, shape.height);
          const obstacles = game.vehicles.vehicles
            .filter((other) => other !== car && other.carSpec && Math.hypot(shape.x - other.pos.x, shape.z - other.pos.z) < 15)
            .map(pose);
          for (const segment of segments) run.overlap = Math.max(run.overlap, resolveCapsule(shape, [segment], [], [], 1).contact?.depth ?? 0);
          for (const circle of circles) run.overlap = Math.max(run.overlap, resolveCapsule(shape, [], [circle], [], 1).contact?.depth ?? 0);
          for (const other of obstacles) run.overlap = Math.max(run.overlap, resolveCapsule(shape, [], [], [other], 1).contact?.depth ?? 0);

          const progress = path.project(shape.x, shape.z).s;
          run.progress = Math.max(run.progress, progress);
          if (progress - run.progressMark >= 0.3) {
            run.progressMark = progress;
            run.lastProgress = game.simTime;
          }
          run.stall = Math.max(run.stall, game.simTime - run.lastProgress);
          const section = sections.find(({ end }) => end >= progress) ?? sections.at(-1);
          const { left, right } = crossSection(progress, section.width, segments, circles);
          const width = Math.max(0, right - left);
          run.currentWidth = width;
          if (width < run.narrowest.width) {
            run.narrowest = { width, time: game.simTime - run.start, street: section.name, x: shape.x, z: shape.z };
          }
          run.parking = Math.max(run.parking, game.parking.slotsNear(shape.x, shape.z, 7).length);
          if (run.progress >= path.length - 1 && Math.hypot(shape.x - endX, shape.z - endZ) <= 1.5) {
            run.finished = true;
            break;
          }
          if (run.stall > 5 || run.overlap > 0.05) {
            const probe = { ...shape, radius: shape.radius + 0.15 };
            run.blocker = segments.find((segment) => resolveCapsule(probe, [segment], [], [], 1).hit)
              ?? circles.find((circle) => resolveCapsule(probe, [], [circle], [], 1).hit)
              ?? obstacles.find((other) => resolveCapsule(probe, [], [], [other], 1).hit);
            break;
          }
        }
        const time = game.simTime - run.start;
        const done = run.finished || time >= timeLimit || run.stall > 5 || run.overlap > 0.05;
        if (freeze || done) { stop(); game.paused = true; }
        return { done, time, timeLimit, ...run, end: { x: car.pos.x, z: car.pos.z, heading: car.heading, speed: car.speed } };
      },
    };
    return { x, z, length: path.length, streets: names, widths: [...new Set(sections.map(({ width }) => width))] };
  }, STREETS);

  await page.waitForFunction(({ x, z }) => window.game.world.travelReady(x, z, 300), route, { timeout: 60_000 * T });
  console.log(`Trasa ${route.streets.join(' → ')}: ${route.length.toFixed(1)} m, vozovka ${route.widths.join('/')} m`);
  const failures = [];
  const narrowWidth = Math.min(...route.widths) - 1;
  for (const [kind, body] of [['car', 'hatchback'], ['van', 'van'], ['fire', 'fire'], ['van', 'wasteTruck']]) {
    await page.evaluate(([kind, body]) => window.narrowStreets.start(kind, body), [kind, body]);
    let result;
    for (let time = SHOTS ? 0.5 : Infinity; ; time += 0.5) {
      result = await page.evaluate(([time, freeze]) => window.narrowStreets.advance(time, freeze), [time, SHOTS]);
      if (SHOTS && result.currentWidth < narrowWidth) {
        await page.screenshot({ path: `${out}/${body}-${time.toFixed(1).padStart(5, '0')}.png` });
      }
      if (result.done) break;
    }
    const { finished, time, timeLimit, stall, overlap, narrowest, parking, progress, end, impact, blocker } = result;
    console.log(body, { finished, time, timeLimit, stall, overlap, parking, progress, narrowest, end, impact, blocker });
    if (!finished || time > timeLimit || stall > 5 || overlap > 0.05 || parking < 1) {
      failures.push(body);
      await page.screenshot({ path: `${out}/${body}-nedokonceno.png` });
    }
  }
  assert.deepEqual(errors, [], 'Chyby prohlížeče');
  assert.deepEqual(failures, [], 'Vozidla, která nesplnila podmínky průjezdu');
} finally {
  await browser.close();
}
