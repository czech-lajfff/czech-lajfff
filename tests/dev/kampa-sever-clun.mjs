// #550 · A = nezměněné drive, B = pouze pokus v kopii. Nový profil Playwrightu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { frame } from '../../tools/ipr-3d/kampa-sever-clun.mjs';
import { routes } from '../../tools/ipr-3d/kampa.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

async function measure(route) {
  const { frame, guard, obstruction, protect, component } = await import('/tools/ipr-3d/kampa-sever-clun.mjs');
  const { Matrix4, Raycaster, Ray, Vector3, Box3 } = await import('/node_modules/.vite/deps/three.js');
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const { sightseeingRoute } = await import('/src/transit/Sightseeing.ts');
  const { vehicleExit } = await import('/src/vehicles/vehicleExit.ts');
  const g = window.game;
  const { collision, vehicles, input, player, terrain, transitSys, attractions, camera, renderer } = g;
  const check = (v, msg) => { if (!v) throw Error(msg); };
  const axis = frame(route), { world, local, heading } = axis;
  const center = world(0, 0), level = terrain.waterLevelAt(center.x, center.z);
  const ground = (x, z) => collision.groundAt(x, z, -Infinity);
  const docks = vehicles.vehicles.filter(v => v.kind === 'boat').map(({ pos: { x, z } }) => ({
    x, z, pool: terrain.water.pool(x, z), level: ground(x, z).level,
  }));
  const distance = path => path.project(center.x, center.z).d;
  check(attractions.race.buildCourse(), 'Chybí závod');
  const missions = {
    buoys: attractions.race.checkpoints, race: distance(attractions.race.line),
    sightseeing: distance(sightseeingRoute),
    cruises: Object.values(transitSys.cruises.paths).map(distance),
    ferries: transitSys.lines.filter(l => l.route.mode === 'ferry').map(l => distance(l.track)),
  };

  const br = collision.bridges;
  br.updateVisibility(new Vector3(center.x, 3, center.z));
  br.group.updateMatrixWorld(true);
  const up = (x, z) => new Raycaster(new Vector3(x, level, z), new Vector3(0, 1, 0), 0, 20)
    .intersectObject(br.group)[0];
  const faces = new Map(), gaps = [];
  for (let i = -15; i <= 15; i++) for (const n of [-3, 0, 3]) {
    const { x, z } = world(i / 10, n);
    const hit = up(x, z);
    check(hit?.object === br.batch.mesh && ground(x, z).water, 'Chybí deska nebo voda');
    const { object, batchId, face } = hit;
    const m = object.getMatrixAt(batchId, new Matrix4()).premultiply(object.matrixWorld);
    faces.set(batchId + ':' + hit.faceIndex, [face.a, face.b, face.c].map(j =>
      new Vector3().fromBufferAttribute(object.geometry.attributes.position, j).applyMatrix4(m)));
    gaps.push(hit.point.y - level);
  }
  const ceiling = [...faces.values()];
  const deck = obstruction(axis, ceiling.map(t => t.map(p => p.toArray())), level, 3.4);
  const reach = [null, deck].map(d => component(terrain.water, axis, d));
  const boat = new Vehicle('boat', center.x, center.z, 0, '#117a65');
  const { root } = boat.model, { pos, spec } = boat;
  boat.setDetailed(true);
  const box = new Box3();
  root.traverseVisible(o => { if (o.isMesh) box.expandByObject(o, true); });
  const hull = { fore: box.max.z, aft: -box.min.z, radius: spec.radius };
  const gate = guard(axis, deck, hull);
  const pose = () => ({ x: pos.x, z: pos.z, heading: boat.heading });
  const here = () => local(pos.x, pos.z);
  // Nezávislý svědek jako v #718: hrana skutečného trojúhelníku protíná spodní líc.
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

  // Běžný hráč i model. V dalším běhu se vstup předává klávesnicí přes Playwright.
  vehicles.addVehicle(boat);
  vehicles.enter(boat);
  check(vehicles.current === boat, 'Nelze nastoupit');
  vehicles.wind.set(1, 0, 0);
  let protectedStep;
  function start({ x, z }, h, speed = 0) {
    check(ground(x, z).water && ground(x, z).level === level, 'Start mimo vodu');
    pos.set(x, level, z);
    boat.heading = h;
    boat.lean = boat.steerAngle = 0;
    boat.speed = speed;
    vehicles.place(boat);
    protectedStep = protect(vehicles, boat, gate);
  }
  function step(B, dt, throttle, steer = 0) {
    for (const [key, value] of Object.entries({ W: throttle, S: -throttle, A: steer, D: -steer }))
      input.setVirtual('Key' + key, Math.max(0, value));
    const stopped = B ? protectedStep(dt) : (vehicles.drive(boat, dt), false);
    check(player.pos.equals(pos) && ground(pos.x, pos.z).level === level, 'Pohyb mimo člun nebo úsek');
    return stopped;
  }
  const shots = [];
  function capture(B, sign) {
    const eye = world(2.5, -sign * 14), target = world(0, -sign * 2);
    camera.position.set(eye.x, 2.2, eye.z);
    camera.lookAt(target.x, 1.4, target.z);
    renderer.render(g.scene, camera);
    const { calls, triangles } = renderer.info.render;
    shots.push({ B, sign, calls, triangles, png: renderer.domElement.toDataURL() });
  }
  const trips = [];
  for (const sign of [-1, 1]) for (const [offset, slope] of [[0, 0], [-1, 0], [1, 0], [.3, -.05]])
    for (const dt of [.05, 1 / 30, 1 / 60]) for (const fast of [false, true]) for (const B of [false, true]) {
      const n = -sign * (fast ? 9.5 : 8.55);
      start(world(offset + slope * n, n), heading + Math.atan(slope) + (sign < 0 ? Math.PI : 0),
        fast ? spec.maxSpeed : 0);
      check(!gate.overlaps(pose()), 'Překryv na startu');
      let stop = false, hit = false, steps = 0, shot = false;
      while (sign * here().n < 8.55 && !stop && steps * dt < 8) {
        stop = step(B, dt, 1);
        steps++;
        if (B) check(!gate.overlaps(pose()), 'Průnik v B');
        if (!hit && (stop || Math.abs(here().n) < 1)) hit = intersects();
        if (!shot && !fast && !offset && dt === .05 && sign * here().n > -0.2) {
          capture(B, sign); shot = true;
        }
      }
      const end = here().n;
      check(B ? stop && !hit && !boat.speed : hit && sign * end >= 8.55, 'Změna průniku či průjezdu');
      if (B) {
        const fixed = pose();
        for (let i = 0; i < 10; i++) step(B, dt, 1);
        check(pos.x === fixed.x && pos.z === fixed.z && !boat.speed && !intersects(), 'Popojíždění');
        if (!fast && !offset && dt === .05) capture(B, sign);
        for (let i = 0; i < 3 / dt; i++) step(B, dt, -1);
        check((end - here().n) * sign > 4, 'Nelze vycouvat');
      }
      trips.push({ B, sign, offset, slope, dt, fast, steps, hit, end, back: B ? here().n : null });
    }

  const recovery = [], side = [], corners = [];
  for (const sign of [-1, 1]) {
    const h = heading + (sign > 0 ? Math.PI : 0);
    // Stará kolidující poloha, nikoli formát uložené hry. Dovnitř ne, ven ano.
    for (const n of [0, .02, 3.04, 7.9]) {
      start(world(0, sign * n), h);
      const hit = intersects();
      if (n <= 3.04) check(hit, 'Chybí počáteční průnik');
      if (n) check(step(true, .05, 1), 'Další zanoření');
      for (let i = 0; i < 95; i++) step(true, .05, -1);
      check(sign * here().n > 8.1 && !gate.overlaps(pose()) && !intersects(), 'Uvíznutí po obnově');
      recovery.push({ n, sign, hit, end: here().n });
    }
    // Zádí napřed a šikmý dotyk rohem. Odjet opačným chodem motoru.
    for (const stern of [true, false]) {
      const throttle = stern ? -1 : 1;
      start(world(0, sign * 8), h + (stern ? Math.PI : Math.PI / 3));
      check(!gate.overlaps(pose()), 'Roh v desce již na startu');
      let stopped = false;
      for (let i = 0; i < 80 && !stopped; i++) stopped = step(true, .05, throttle);
      const stop = here().n;
      check(stopped && !boat.speed && !intersects() && !gate.overlaps(pose()), 'Záď nebo roh v desce');
      for (let i = 0; i < 40; i++) step(true, .05, -throttle);
      check((here().n - stop) * sign > 1, 'Nelze odjet po dotyku');
      corners.push({ sign, stern, stop, end: here().n });
    }
    // Snos kolmo na bok, bez motoru. Obrátit vítr, ne člun.
    start(world(0, sign * 5.2), heading + Math.PI / 2);
    vehicles.wind.set(sign * route.uz, -sign * route.ux, 13);
    for (let i = 0; i < 100; i++) step(false, .05, 0);
    const unprotected = here().n;
    check(intersects(), 'Chybí průnik boku v A');
    start(world(0, sign * 5.2), heading + Math.PI / 2);
    for (let i = 0; i < 100; i++) step(true, .05, 0);
    const stop = here().n;
    check(sign * stop > 4.84 && sign * stop < 4.89 && !intersects(), 'Nechráněný bok');
    vehicles.wind.set(-sign * route.uz, sign * route.ux, 13);
    for (let i = 0; i < 40; i++) step(true, .05, 0);
    check(sign * here().n > 5.8, 'Bok uvázl');
    side.push({ sign, unprotected, stop, end: here().n });
    vehicles.wind.set(1, 0, 0);
  }

  // Skutečná jízda podle bodů: jen klávesy, bez úpravy polohy, rychlosti nebo kurzu.
  const channel = [sightseeingRoute.sample(0).slice(0, 2), [-463,-383], [-550,-326], [-585,-270], [-585,-160], [-674,-81],
    [-780,-16], [-804,-11], [-840,-10], [-868,1], [-897,20], [-919,36], [-936,43],
    [-951,51], [-960,68], [-965,91], [-974,110], [-978,125], [-978,168], [-981,218],
    [-981,252], [-985,285], [-987,310], [-991,332], [-996,354], [-1001,375], [-1017,416]];
  const runs = [];
  const inside = channel.findIndex(([, z]) => z === 218);
  for (const inward of [true, false]) for (const B of [false, true]) {
    const path = inward ? channel : channel.slice(0, inside + 1).reverse();
    const [x, z] = path[0];
    start({ x, z }, Math.atan2(path[1][0] - x, path[1][1] - z));
    let stop = false, i = 1, length = 0, hit = false;
    function sail(reverse) {
      const dt = .05;
      for (let j = 0; j < 12000; j++) {
        const [tx, tz] = path[i];
        if (Math.hypot(tx - pos.x, tz - pos.z) < 3) {
          if (i === (reverse ? 0 : path.length - 1)) return;
          i += reverse ? -1 : 1;
          continue;
        }
        const angle = Math.atan2(tx - pos.x, tz - pos.z) - boat.heading + (reverse ? Math.PI : 0);
        const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
        const direction = reverse ? -1 : 1;
        const before = pose();
        stop = step(B, dt, reverse || boat.speed < 2.5 ? direction : 0,
          Math.abs(turn) > .01 ? direction * Math.sign(turn) : 0);
        length += Math.hypot(pos.x - before.x, pos.z - before.z);
        if (B) check(!gate.overlaps(pose()), 'Překryv na dlouhé trase');
        if (!hit && Math.abs(here().s) < 3 && Math.abs(here().n) < 1) hit = intersects();
        if (stop) return;
      }
    }
    sail(false);
    const end = pose(), reached = i, outward = length, blocked = stop;
    const remaining = Math.hypot(pos.x - path.at(-1)[0], pos.z - path.at(-1)[1]);
    const exit = vehicleExit(collision, pos, boat.heading, spec.radius, true);
    i--;
    sail(true);
    const back = pose(), error = Math.hypot(x - pos.x, z - pos.z);
    const landing = vehicleExit(collision, pos, boat.heading, spec.radius, true);
    check(error < 3 && !stop && blocked === B && hit !== B && (B ? remaining > 300 : remaining < 3),
      'Nečekaná dostupnost Čertovky nebo návrat: ' + JSON.stringify({ B, inward, reached, end, error }));
    runs.push({ inward, B, end, reached, outward, blocked, hit, remaining, exit, length, back, error, landing });
  }

  // Kontrolní pole Karlova mostu nad Vltavou.
  const control = [];
  for (const sign of [-1, 1]) for (const B of [false, true]) {
    start({ x: -746, z: 107 - sign * 20 }, sign < 0 ? Math.PI : 0);
    let min = Infinity;
    for (let i = 0; i < 142; i++) {
      check(!step(B, .05, 1), 'Zásah mimo V019');
      for (const dx of [-spec.radius, 0, spec.radius]) {
        const hit = up(pos.x + dx, pos.z);
        if (hit) min = Math.min(min, hit.distance);
      }
    }
    check(Number.isFinite(min) && min > 3.4 && sign * (pos.z - 107) > 15, 'Neprůjezdné kontrolní pole');
    control.push({ sign, B, min, end: pose() });
  }

  for (const key of ['W', 'S', 'A', 'D']) input.setVirtual('Key' + key, 0);
  // První poloha pro skutečnou smyčku hry (A). Bez zásahu do drive.
  start(world(0, 9.5), heading + Math.PI);
  window.probe567 = () => ({ n: here().n, hit: intersects(), speed: boat.speed });
  return { reach, missions, docks, deck, hull, min: Math.min(...gaps), shots, trips, recovery, side, corners, runs, control };
}

const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(readFileSync('public/data/world/pipeline.json')));
const route = routes().find(r => r.id === 28702005);
const out = 'test-results/567';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  async function play() {
    await startGame(page, { buttonTimeout: 60000 * T });
    await page.waitForFunction(() => window.game?.started);
    await clearWeather(page);
  }
  await play();
  await page.evaluate(() => {
    const { player, time, rig } = window.game;
    time.paused = true;
    time.seconds = 13 * 3600;
    player.spawn(-936, 43);
    rig.target.copy(player.pos);
    rig.snap();
  });
  await page.waitForFunction(() => {
    const { world, terrain } = window.game;
    return world.measurementStatus(-936, 43, 810).ready && !terrain.uploading;
  }, null, { timeout: 60000 * T });
  const result = await page.evaluate(measure, route);
  for (const shot of result.shots) {
    const file = engine + '-' + (shot.B ? 'B' : 'A') + (shot.sign > 0 ? '-ven' : '-dovnitr') + '.png';
    writeFileSync(out + '/' + file, Buffer.from(shot.png.split(',')[1], 'base64'));
    delete shot.png;
  }
  console.table(result.runs.map(({ inward, B, reached, outward, remaining, hit, blocked, error }) =>
    ({ inward, B, reached, outward, remaining, hit, blocked, error })));
  assert.equal(result.min.toFixed(3), '1.170');
  assert.equal(result.trips.length, 96);
  assert.equal(result.shots.length, 4);
  assert.deepEqual(result.reach.map(r => r.closed), [false, true]);
  assert.deepEqual(result.docks.map(d => d.pool), [1, 0, 2]);
  const m = result.missions;
  assert.equal(m.buoys, 15);
  assert.ok(m.ferries.length && Math.min(m.race, m.sightseeing, ...m.cruises, ...m.ferries) > 180);
  for (let i = 0; i < 4; i += 2) {
    assert.deepEqual(result.control[i].end, result.control[i + 1].end);
    const [a, b] = result.shots.slice(i, i + 2);
    assert.deepEqual([a.calls, a.triangles], [b.calls, b.triangles]);
  }
  await page.keyboard.down('w');
  result.keyboard = await page.evaluate(async () => {
    const sample = window.probe567;
    const start = sample();
    let hit = false;
    const until = window.game.simTime + 8;
    while (window.game.simTime < until && sample().n > -8.55) {
      await window.game.waitSim(.02);
      hit ||= sample().hit;
    }
    return { start, hit, end: sample() };
  });
  await page.keyboard.up('w');
  console.log(result.keyboard);
  assert.ok(result.keyboard.start.n > 8.55 && result.keyboard.hit && result.keyboard.end.n <= -8.55);

  // Skutečné uložení a nový start: ve vozidle se neukládá jeho poloha.
  result.saves = [];
  const { local, world } = frame(route);
  const closeTo = ({ x, z }, [sx, sz]) => Math.hypot(x - sx, z - sz) < .01;
  for (const n of [null, 0, -9, 9]) {
    const saved = await page.evaluate(async point => {
      const g = window.game;
      if (point) {
        g.player.spawn(point.x, point.z, 0, -Infinity);
        await g.waitSim(.5);
      }
      if (!g.save()) throw Error('Nelze uložit');
      const snapshot = () => {
        const { pos, height } = g.constructor.loadSave();
        const { mode, pos: { x, z } } = g.player;
        return { pos, height, mode, x, z };
      };
      // Herní obsluha pagehide je registrovaná dříve. Proud mohl od ručního zápisu hráče posunout.
      window.addEventListener('pagehide', () => {
        sessionStorage.setItem('v019-pagehide', JSON.stringify(snapshot()));
      }, { once: true });
      return snapshot();
    }, n === null ? null : world(0, n));
    await page.reload();
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
    const hidden = await page.evaluate(() => {
      const record = JSON.parse(sessionStorage.getItem('v019-pagehide'));
      sessionStorage.removeItem('v019-pagehide');
      const { player } = window.game;
      // Zachytit polohu po umístění hráče ještě před prvním krokem simulace.
      const onSpawn = player.onSpawn;
      player.onSpawn = () => {
        player.onSpawn = onSpawn;
        onSpawn?.call(player);
        const { x, z } = player.pos;
        window.spawn567 = { x, z, swimming: player.swimming, time: window.game.simTime };
      };
      return record;
    });
    assert.ok(hidden, 'Chybí záznam při pagehide');
    await play();
    const restored = await page.evaluate(async () => {
      const g = window.game;
      await g.waitSim(.5);
      const { pos, mode, swimming } = g.player;
      return { x: pos.x, z: pos.z, y: pos.y, mode, swimming, current: !!g.vehicles.current, spawn: window.spawn567 };
    });
    console.log({ n, saved, hidden, restored });
    result.saves.push({ n, saved, hidden, restored });
    for (const record of [saved, hidden]) {
      assert.equal(record.mode, n === null ? 'vehicle' : 'foot');
      if (n === null) assert.deepEqual(record.pos, [-936, 43]);
      else assert.ok(closeTo(record, record.pos));
    }
    assert.equal(restored.spawn.time, 0);
    assert.ok(closeTo(restored.spawn, hidden.pos));
    assert.equal(restored.spawn.swimming, n !== null);
    assert.equal(restored.mode, 'foot');
    assert.ok(!restored.current && restored.swimming === (n !== null));
    if (n === null) assert.ok(closeTo(restored, saved.pos));
    else if (n !== 0) assert.equal(Math.sign(local(restored.x, restored.z).n), Math.sign(n));
  }
  writeFileSync(out + '/' + engine + '.json', JSON.stringify({ pipeline, ...result },
    (_, v) => typeof v === 'number' ? +v.toFixed(6) : v, 2) + '\n');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
