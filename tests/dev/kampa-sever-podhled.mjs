// #550 · reprodukce průniku na nezměněném severním vjezdu, nikoli akceptace.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { routes } from '../../tools/ipr-3d/kampa.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

async function measure(route) {
  const { courses, ends, frame, probe } = await import('/tools/ipr-3d/kampa-sever-podhled.mjs');
  const { Ray, Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const { boatBob } = await import('/src/city/wind.ts');
  const { terrain, collision, vehicles, input, water } = window.game;
  const boat = vehicles.vehicles.find(v => v.kind === 'boat');
  const { root } = boat.model;
  root.visible = true;
  const sample = probe(route, terrain, collision.bridges, boat, boatBob(0));
  const { mid, world } = frame(route);
  const { level, hull, rays, triangles } = sample;
  for (const { x, z } of rays) {
    const g = collision.groundAt(x, z, -Infinity);
    const down = new Raycaster(new Vector3(x, level + 1, z), new Vector3(0, -1, 0));
    const surface = down.intersectObject(water.mesh)[0];
    if (!surface || Math.abs(surface.point.y - level) > 1e-6) throw Error('Nesouhlasí vykreslená voda');
    if (!g.water || g.level !== level || collision.resolve(x, z, hull.radius, level - 0.5, 1.5).hit)
      throw Error('Nevolný původní pás #705');
  }
  // Stačí jediná úsečka hrany viditelného modelu protínající spodní líc.
  const ceiling = triangles.map(t => t.map(p => new Vector3(...p)));
  function intersects() {
    root.updateMatrixWorld(true);
    let found = false;
    root.traverseVisible(mesh => {
      if (!mesh.isMesh || found) return;
      const { index, attributes: { position } } = mesh.geometry;
      const vertex = i => new Vector3().fromBufferAttribute(position, index ? index.getX(i) : i)
        .applyMatrix4(mesh.matrixWorld);
      for (let i = 0; i < (index ?? position).count; i += 3) {
        const points = [vertex(i), vertex(i + 1), vertex(i + 2)];
        for (const [j, p] of points.entries()) {
          const delta = points[(j + 1) % 3].clone().sub(p), length = delta.length();
          const edge = new Ray(p, delta.normalize());
          for (const tri of ceiling) {
            const hit = edge.intersectTriangle(...tri, false, new Vector3());
            if (hit && hit.distanceTo(p) < length) { found = true; return; }
          }
        }
      }
    });
    return found;
  }

  vehicles.wind.set(1, 0, 0);
  function trip(course, sign) {
    const [[x, z], [tx, tz]] = ends(mid, course, sign).map(world);
    const length = Math.hypot(tx - x, tz - z);
    const { pos } = boat;
    pos.set(x, level, z);
    boat.heading = Math.atan2(tx - x, tz - z);
    boat.lean = boat.steerAngle = boat.speed = 0;
    let crossed = false, steps = 0, distance = 0;
    while (distance < length && steps < 250) {
      const g = collision.groundAt(pos.x, pos.z, -Infinity);
      if (!g.water || g.level !== level || vehicles.wakeAt(boat, pos.x, pos.z) !== 0)
        throw Error('Mimo klidnou hladinu');
      input.setVirtual('KeyW', Number(boat.speed < 4));
      vehicles.drive(boat, 0.05);
      steps++;
      distance = ((pos.x - x) * (tx - x) + (pos.z - z) * (tz - z)) / length;
      if (Math.abs((pos.x - x) * (tz - z) - (pos.z - z) * (tx - x)) > length * 0.001)
        throw Error('Odchýlení od přímky');
      if (!crossed && Math.abs(distance - length / 2) < 1) crossed = intersects();
    }
    input.setVirtual('KeyW', 0);
    return { course, sign, distance, steps, crossed };
  }
  return { sample, trips: courses.flatMap(c => [trip(c, 1), trip(c, -1)]) };
}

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
    const { time, player, rig } = window.game;
    time.paused = true;
    player.spawn(-936, 43);
    rig.target.copy(player.pos);
    rig.snap();
  });
  await page.waitForFunction(() => {
    const { world, terrain } = window.game;
    return world.isAreaLoaded(-936, 43, 250) && !world.pendingApply && world.lodDone && !terrain.uploading;
  }, null, { timeout: 60000 * T });
  const result = await page.evaluate(measure, routes().find(r => r.id === 28702005));
  assert.deepEqual(errors, []);
  mkdirSync('test-results/560', { recursive: true });
  writeFileSync('test-results/560/' + engine + '.json', JSON.stringify(result,
    (_, v) => typeof v === 'number' ? +v.toFixed(6) : v, 2) + '\n');
  console.table(result.trips);
  assert.equal(result.sample.triangles.length, 2);
  assert.equal(result.sample.rays.length, 93);
  assert.equal(Math.min(...result.sample.rays.map(r => r.gap)).toFixed(3), '1.170');
  assert.equal(result.sample.hull.required705.toFixed(3), '3.030');
  assert.equal(result.trips.length, 8);
  assert.ok(result.trips.every(t => t.distance >= 17.1 && t.crossed), 'Změna průjezdu nebo průniku');
} finally {
  await browser.close();
}
