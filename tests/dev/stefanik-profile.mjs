// Dev server: výchozí běh změří hru, pak s IPR i bez něj vyzkouší jen výpočet
// deckAt (ne geometrii ani troleje). --integrace vyžaduje skutečné zapojení v obou bězích.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

// --podjezd měří severní podjezd a oba směry linky 17 po horním nábřeží.
const northOnly = process.argv.includes('--podjezd');
const integrated = northOnly || process.argv.includes('--integrace');
const browser = await launchBrowser({ longRun: true });
console.log(describe(browser));

async function run(outage, model) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  let failed = 0;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(outage && /503/.test(m.text()) && m.location().url.includes('/ipr-3d/'))) errors.push(m.text());
  });
  if (outage) await page.route('**/ipr-3d/**', route => {
    failed++;
    return route.fulfill({ status: 503 });
  });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.started);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 48, true);
    g.player.spawn(406, -753);
  });
  await page.waitForFunction(() => !window.game.world.missingAround(406, -753).missing, null, { timeout: 120000 });
  // Bez grafu vrací roadSurfaceAt výchozí asfalt i mimo silnici.
  await page.waitForFunction(() => !!window.game.roads?.graph, null, { timeout: 90000 });
  const result = await page.evaluate(measure, { model, northOnly });
  await page.close();
  console.log(JSON.stringify({ outage, failed, ...result }, (_, v) => typeof v === 'number' ? +v.toFixed(4) : v));
  assert.deepEqual(errors, []);
  if (outage) assert.ok(failed > 0);
  assert.ok(result.boat.room > 5 && result.boat.margin > 0);
  assert.ok(result.predicted < 0.25);
  if (integrated || model) {
    for (const trip of result.trips) {
      if (northOnly && !trip.name.startsWith('dolní sever')) continue;
      const limit = trip.name.startsWith('dolní sever') ? 0.05 : 0.3;
      assert.ok(trip.done && trip.step < limit && trip.surface < limit && trip.error < 0.5 && !trip.wrong, trip.name);
    }
    assert.equal(result.trams.length, northOnly ? 2 : 4);
    for (const t of result.trams) {
      assert.ok(t.done && t.step < 0.1 && !t.wrong, t.line);
      if (integrated) assert.ok(t.meshStep < 0.1 && t.meshGap < 0.1, 'Trolej ' + t.line);
    }
    if (northOnly) {
      assert.deepEqual(result.trams.map(t => t.sign).sort(), [-1, 1]);
      return result;
    }
    assert.ok(result.actual < 0.25);
    assert.ok(Math.max(...result.jumps) < 0.15);
    if (integrated) {
      assert.ok(result.boat.room > 8);
      for (const cut of result.under) assert.ok(cut.hits === 97 && cut.room > 3.9);
    }
  }
  return result;
}

async function measure({ model, northOnly }) {
  const { stefanikAxis: axis, stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const { Polyline, angleDiff } = await import('/src/core/util.ts');
  const { Ray, Vector3 } = await import('/node_modules/three/build/three.core.js');
  const { collision, vehicles, player, input, terrain, transitSys: sys } = window.game;
  const { bridges } = collision, profile = stefanikProfile(terrain);
  const { point, station } = axis;
  // Pouze testovací instance v zavírané stránce. Při --integrace nic nepřepisujeme.
  const original = bridges.deckAt.bind(bridges);
  if (model) bridges.deckAt = (x, z) => profile.deckAt(x, z) ?? original(x, z);

  // Kontrolní řezy s, u, Bpv; průsečíky os DI, nikoli odhad podle středu mostu.
  const cuts = [
    [0, -6.34, 192.34], [0, 6.1, 192.52], [47, -6.21, 193.54], [47, 6.69, 193.67],
    [76, -5.68, 194.28], [76, 6.61, 194.26], [143, -5.89, 195.32], [143, 6.41, 195.31],
    [210, -6.13, 196.09], [210, 6.22, 196.07], [252, -6.85, 196.52], [252, 6.31, 196.57],
    [268, -5.27, 196.53], [268, 5.32, 196.65], [278, -4.41, 197.15], [278, 4.31, 196.68],
    [0, -1.08, 192.46], [47, 1.89, 193.75], [143, -1.25, 195.42], [244, 1.65, 196.58],
  ];
  const delta = sample => Math.max(...cuts.map(([s, u, h]) => {
    const y = sample(...point(s, u));
    if (!Number.isFinite(y)) throw Error('Chybí horní povrch v řezu ' + s);
    return Math.abs(y + terrain.waterLevelAsl - h);
  }));
  const predicted = delta(profile.deckAt);
  // Stejný krok i při nedokončené jízdě: nejvyšší dosažitelný povrch bez nápovědy patra.
  const jumps = [-10, -6, -1.5, 1.5, 6, 10].map(u => {
    let high = 0, last;
    for (let s = -28; s <= 286; s += 0.25) {
      const { y } = collision.groundAt(...point(s, u));
      if (last !== undefined) high = Math.max(high, Math.abs(y - last));
      last = y;
    }
    return high;
  });
  const actual = delta((x, z) => collision.groundAt(x, z).y);

  // Odspodu do skutečných trojúhelníků LOD0. Kolize samy výšku člunu netestují.
  const mesh = bridges.batch.mesh, { index, attributes: { position } } = mesh.geometry;
  const triangles = [];
  for (const { fullId } of bridges.cells) {
    const { indexStart, indexCount } = mesh.getGeometryRangeAt(fullId);
    for (let i = indexStart; i < indexStart + indexCount; i += 3) {
      const first = index.getX(i);
      if (Math.abs(position.getX(first) - 406) > 100 || Math.abs(position.getZ(first) + 753) > 200) continue;
      triangles.push([0, 1, 2].map(j => new Vector3().fromBufferAttribute(position, index.getX(i + j))));
    }
  }
  const boat = { room: Infinity, margin: Infinity, hits: 0 };
  const ray = new Ray(), hit = new Vector3();
  ray.direction.set(0, 1, 0);
  function bottom(x, z) {
    ray.origin.set(x, -10, z);
    let y = Infinity;
    for (const [a, b, c] of triangles) if (ray.intersectTriangle(a, b, c, false, hit)) y = Math.min(y, hit.y);
    return y;
  }
  const under = [[28.7, -0.115], [259.8, 0.11]].map(([s, slope]) => {
    let room = Infinity, hits = 0;
    for (let i = -48; i <= 48; i++) {
      const [x, z] = point(s + i / 4 * slope, i / 4);
      const y = bottom(x, z);
      if (Number.isFinite(y)) hits++;
      room = Math.min(room, y - terrain.heightAt(x, z));
    }
    return { s, hits, room };
  });
  const walls = bridges.walls.filter(w => Math.abs(w.ax - 406) < 60 && Math.abs(w.az + 758) < 50)
    .map(w => new Polyline([w.ax, w.az, w.bx, w.bz]));
  const course = u => point(147.83 - (u - 1.82) * (u < 1.82 ? 0.011 : 0.036), u);
  for (let i = -80; i <= 80; i++) {
    const [x, z] = course(i / 4);
    const y = bottom(x, z);
    if (isFinite(y)) boat.hits++;
    boat.room = Math.min(boat.room, y - terrain.waterLevelAt(x, z));
    for (const wall of walls) boat.margin = Math.min(boat.margin, wall.project(x, z).d - 1.8);
  }
  if (boat.hits < 90 || !isFinite(boat.margin)) throw Error('Neúplný řez plavebním polem.');

  // Stejný regulátor v obou verzích. Hráče ani vozidlo v průběhu trasy neposouváme.
  const trips = [];
  vehicles.grip = 1;
  vehicles.wind.set(0, 0, 0);
  const dt = 0.05;
  function travel(name, kind, points, below = false) {
    const track = new Polyline(points.flat());
    const [x, z, yaw] = track.sample(0);
    const lowerStart = below && name === 'dolní jih';
    player.spawn(x, z, yaw, lowerStart ? -Infinity : Infinity);
    const v = kind === 'foot' ? null : new Vehicle(kind, x, z, yaw, '#464646');
    if (v) {
      if (kind === 'boat' && v.spec.radius !== 1.8) throw Error('Změnil se poloměr člunu.');
      v.paid = true;
      vehicles.addVehicle(v);
      vehicles.enter(v);
      if (vehicles.current !== v) throw Error('Nepodařilo se nastoupit.');
    }
    // spawn zakládá chodce 5 cm nad povrchem. Nech ho nejprve dosednout
    // v klidu, aby krok měřil změnu při chůzi od prvního metru.
    if (!v && below) player.update(dt, yaw);
    const p = v?.pos ?? player.pos;
    const trip = { name, done: false, step: 0, surface: 0, distance: 0, wrong: false, error: 0 };
    let floor = kind === 'boat' ? terrain.waterLevelAt(x, z) : collision.groundAt(x, z, p.y).y;
    for (let k = 0; k < 3300; k++) {
      const { s, d } = track.project(p.x, p.z);
      trip.distance = s;
      trip.error = Math.max(trip.error, d);
      if (s >= track.length - 0.5) { trip.done = d < 1; break; }
      const [tx, tz] = track.sample(s + (v ? 4 : 1));
      const target = Math.atan2(tx - p.x, tz - p.z), before = p.y;
      input.setVirtual('KeyW', !v || v.speed < 8 ? 1 : 0);
      if (v) {
        const steer = angleDiff(v.heading, target) * 1.5;
        input.setVirtual('KeyA', steer);
        input.setVirtual('KeyD', -steer);
        vehicles.drive(v, dt);
        if (vehicles.current !== v) { trip.wrong = true; break; }
      } else player.update(dt, target);
      const ground = collision.groundAt(p.x, p.z, p.y);
      // Člun se pohupuje podle skutečného času; sledujeme změnu hladiny, nikoli animaci.
      if (kind !== 'boat') trip.step = Math.max(trip.step, Math.abs(p.y - before));
      const surface = kind === 'boat' ? terrain.waterLevelAt(p.x, p.z) : ground.y;
      trip.surface = Math.max(trip.surface, Math.abs(surface - floor));
      floor = surface;
      const st = station(p.x, p.z);
      if (below ? ground.bridge || ground.water : kind === 'boat' ? !terrain.isWater(p.x, p.z)
        : ground.water || (st > 1 && st < 260 && !ground.bridge)) trip.wrong = true;
    }
    for (const key of ['KeyW', 'KeyA', 'KeyD']) input.setVirtual(key, 0);
    if (v && vehicles.current === v) {
      vehicles.current = null;
      vehicles.removeVehicle(v);
      player.mode = 'foot';
    }
    trips.push(trip);
  }
  const route = pairs => pairs.map(([s, u]) => point(s, u));
  travel('sever', 'car', route([[-28, 5.9], [250, 6.2], [272, 6.3], [286, 4]]));
  travel('jih', 'car', route([[286, -5], [267, -7], [241, -5.9], [-28, -5.9]]));
  travel('jižní sjezd', 'car', route([[70, -5.7], [-28, -5.9]]));
  travel('pěší západ', 'foot', route([[286, -10], [251, -10.8], [55, -9.7], [-28, -10.4]]));
  travel('pěší východ', 'foot', route([[-28, 10.4], [248, 10.5], [269, 11], [287, 11]]));
  travel('dolní jih', 'car', route([[32, -28], [25.5, 28]]), true);
  // Severní nájezdy začínají mimo most. Založení přímo pod asfaltem
  // by skrylo propad na obou koncích spojky 106516483.
  const north = [[316, -854.3], [325.4, -855.2], [342, -857.2], [372, -863.7],
    [403.6, -872.1], [418.2, -876.3], [473.4, -892.4]];
  for (const kind of ['car', 'ebike', 'foot']) {
    travel('dolní sever ' + kind, kind, north, true);
    travel('dolní sever zpět ' + kind, kind, [...north].reverse(), true);
  }
  for (const off of [-1.4, 1.4]) {
    travel('dolní sever okraj ' + off, 'car', north.map(([x, z]) => [x + 0.26 * off, z + 0.966 * off]), true);
  }
  for (const sign of [-1, 1]) travel('člun ' + sign, 'boat', [course(-20 * sign), course(1.82), course(20 * sign)]);

  // Skutečné spoje přes střed mostu, po jednom na směr a odbočku. Vstupní
  // stav před úsekem, dále běžný krok Transit včetně brzdění a zastávek.
  player.spawn(...point(265, 0));
  sys.overhead.update(player.pos);
  const trams = [], used = new Set();
  for (const car of sys.cars) {
    if (car.kind !== 'tram' || !sys.lineActive(car.line)) continue;
    const { track, stopS, route } = car.line;
    let sign, end;
    if (northOnly) {
      // Linka 17 jede po horním nábřeží, přes střed mostu neprojíždí.
      if (route.short !== '17') continue;
      const a = track.project(360, -875).s, b = track.project(510, -918).s;
      sign = Math.sign(b - a);
      if (used.has(sign)) continue;
      used.add(sign);
      car.s = Math.min(a, b);
      end = Math.max(a, b);
    } else {
      const { s, d } = track.project(...point(143, 0));
      if (d > 4) continue;
      sign = Math.sign(station(...track.sample(s + 5)) - 143);
      const key = sign + '/' + Math.sign(axis.lateral(...track.sample(s + sign * 170)));
      if (used.has(key)) continue;
      used.add(key);
      car.s = s - 190;
      end = s + 190 + car.length;
    }
    car.speed = car.dwell = 0;
    car.stoppedAt = -1;
    car.next = stopS.findIndex(stop => stop > car.s);
    if (car.next < 0) car.next = stopS.length;
    car.y = Infinity;
    for (const part of car.extra ?? []) part.position.y = Infinity;
    sys.place(car, player.pos);
    trams.push({ car, end, line: route.short, sign, step: 0, meshStep: 0, meshGap: 0, wrong: false, done: false });
  }
  // Odstranění vozů nevrátí čas a pořadí výpočtu odstupů na začátek.
  // Oba běhy proto začnou se stejným prázdným seznamem a stejným časem.
  const spacing = new sys.spacing.constructor();
  spacing.watched = sys.spacing.watched;
  sys.spacing = spacing;
  sys.cars.splice(0, sys.cars.length, ...trams.map(t => t.car));
  for (const car of sys.cars) sys.spacing.add(car);
  for (let k = 0; k < 1800 && trams.some(t => !t.done); k++) {
    const old = trams.map(({ car }) => ({ y: car.y, mesh: car.mesh.position.y }));
    sys.update(dt);
    trams.forEach((t, i) => {
      if (t.done) return;
      const { mesh, y, s } = t.car;
      // Transit.place nejdřív řeší y v ose GTFS a až pak model přitáhne
      // k troleji včetně posunu v XZ. Nezaměňovat dvě různá místa.
      const [x, z] = t.car.line.track.sample(s - t.car.partLen / 2);
      t.step = Math.max(t.step, Math.abs(y - old[i].y));
      if (!mesh.visible || Math.abs(y - collision.groundAt(x, z).y) > 0.1) t.wrong = true;
      const p = mesh.position;
      t.meshStep = Math.max(t.meshStep, Math.abs(p.y - old[i].mesh));
      t.meshGap = Math.max(t.meshGap, Math.abs(p.y - collision.groundAt(p.x, p.z).y));
      t.done = s >= t.end;
    });
  }
  return { model, actual, predicted, jumps, under, boat, trips, trams: trams.map(({ car, ...t }) => t) };
}

try {
  if (northOnly) await run(false, false);
  else {
    if (!integrated) await run(false, false);
    const live = await run(false, !integrated);
    const fallback = await run(true, !integrated);
    assert.deepEqual(fallback, live);
  }
} finally {
  await browser.close();
}
