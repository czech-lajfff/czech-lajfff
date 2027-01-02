// Jediná lávka OSM 28702063. Včetně druhého načtení s HTTP 503 pro místní střechy IPR.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { prepareBudget } from '../lib/budgetTiles.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const world = file => readFileSync('public/data/world/' + file);
const { roads } = decodeTile(world('t_-2_0.bin')), { bridges } = decodeBase(world('base.bin'));
const paths = Object.fromEntries([28702063, 28702057, 1234073371, 28702060, 297318155, 884738457, 482069109]
  .map(id => [id, Array.from(roads.find(r => r.id === id).p)]));
assert.deepEqual(paths[28702063], Array.from(bridges.find(b => b.id === 28702063).p));
const controls = [27629454, 28702005, 102252345].map(id => ({ id, p: Array.from(bridges.find(b => b.id === id).p) }));

async function measure({ paths, controls }) {
  const { Polyline } = await import('/src/core/util.ts');
  const { Vector3, Raycaster, Box3 } = await import('/node_modules/.vite/deps/three.js');
  const { player, collision, terrain, input, vehicles, multiDrawFallback } = window.game;
  const { bridges } = collision;
  const [ax, az, bx, bz] = paths[28702063];
  const length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length;
  const at = (s, n = 0) => [ax + s * ux - n * uz, az + s * uz + n * ux];
  const mid = length / 2, start = -5.8, end = length + 2.6;
  bridges.updateVisibility(new Vector3(ax, 0, az));
  function ray([x, z], up = false) {
    const r = new Raycaster(new Vector3(x, up ? 0 : 20, z), new Vector3(0, up ? 1 : -1, 0));
    return r.intersectObject(bridges.group, true)[0]?.point.y ?? null;
  }

  // Tři nezávislé kontrolní mosty a otisk #704, včetně kolize a podhledu.
  const neighbours = controls.map(({ id, p }) => {
    const line = new Polyline(p);
    const samples = Array.from({ length: 41 }, (_, i) => {
      const [x, z] = line.sample(i * line.length / 40);
      const g = collision.groundAt(x, z);
      return [bridges.deckAt(x, z), ray([x, z]), ray([x, z], true), g.y, g.water, collision.resolve(x, z, 0.35, g.y).hit];
    });
    return { id, samples };
  });

  // Ze suché země přes obě otevřené hrany. Zvlášť zvenčí proti líci zdi.
  let gap = 0, seam = 0, samples = 0, paving = Infinity;
  const roads = window.game.roads.meshes.group;
  function checkSurface(p, approach = false) {
    const g = collision.groundAt(...p), top = ray(p);
    if (g.water || g.bridge !== (top !== null)) throw Error('Chybí opora nebo kresba: ' + p);
    if (g.bridge) gap = Math.max(gap, Math.abs(top - g.y));
    if (approach && g.bridge) {
      const r = new Raycaster(new Vector3(p[0], 10, p[1]), new Vector3(0, -1, 0));
      const hit = r.intersectObject(roads, true)[0];
      if (hit) paving = Math.min(paving, top - hit.point.y);
    }
    samples++;
    return g;
  }
  for (const [s, sign] of [[start, 1], [end, -1]]) {
    for (const d of [0.001, 0.25, 0.5, 0.74, 1.099]) {
      let last;
      for (let i = -40; i < 40; i++) {
        const g = checkSurface(at(s + sign * d, (i + 0.5) / 20), true);
        if (last) seam = Math.max(seam, Math.abs(last.y - g.y));
        last = g;
      }
    }
    for (const side of [-1, 1]) {
      for (const [d, n] of [[1.5, 0.95], [1.5, 1.65], [0.9, 1.3]]) {
        const p = at(s + sign * d, n * side);
        if (!collision.resolve(...p, 0.35, terrain.heightAt(...p)).hit) throw Error('Průchozí parapet: ' + p);
      }
    }
  }
  for (let i = 0; i <= 270; i++) for (const n of [-0.65, 0, 0.65]) {
    const s = start + 0.001 + (end - start - 0.002) * i / 270;
    if (!checkSurface(at(s, n)).bridge) throw Error('Mezera na lávce');
  }

  // Skutečné větve z dlaždice, nikoliv přímka prodloužená o odhad délky.
  const line = id => new Polyline(paths[id]);
  const xy = (l, d) => l.sample(d).slice(0, 2);
  const west = line(28702057), east = line(1234073371);
  const forks = [28702060, 297318155, 884738457, 482069109].map(id => {
    const l = line(id), distance = Math.min(4, l.length - 0.5);
    const point = d => xy(l, id === 884738457 ? d : l.length - d);
    for (let i = 0; i <= 80; i++) {
      const p = point(distance * i / 80), g = collision.groundAt(...p);
      if (g.bridge || g.water || ray(p) !== null || collision.resolve(...p, 0.35, g.y).hit) throw Error('Odbočka ' + id);
    }
    return point(distance);
  });
  const [sw, door, north, south] = forks;
  const axis = [xy(west, west.length - 6), at(0), at(length), xy(east, 6)];
  const cross = [xy(west, west.cum[1]), at(0), at(length), xy(east, east.length)];
  const routes = [axis, axis, [sw, xy(west, 0), ...cross, north], [sw, xy(west, 0), ...cross, south],
    [door, ...cross, south], ...[-0.45, 0.45].map(n => [at(-6, n), at(length + 6, n)])];
  for (const [s, sign] of [[start, 1], [end, -1]]) {
    routes.push([at(s + sign * 0.45, -2.6), at(s + sign * 0.45, 2.6)]);
    for (const side of [-1, 1]) {
      routes.push([at(s - sign * 0.55, side * 2.6), at(s + sign * 0.9), at(sign > 0 ? end + 1 : start - 1)]);
    }
  }

  const skills = { ...player.skills };
  function walk(points, dt, sprint) {
    const route = new Polyline(points.flat()), [x, z, yaw] = route.sample(0);
    const origin = collision.groundAt(x, z);
    if (origin.water || origin.bridge || collision.resolve(x, z, 0.35, origin.y).hit) throw Error('Neplatný start: ' + points);
    player.spawn(x, z, yaw);
    player.swimming = false;
    player.onGround = true;
    player.skills = { ...skills };
    player.stamina = 1;
    const p = player.pos;
    let s = 0, t = 0, speed = 0, deviation = 0, step = 0, support = origin.y, onDeck = 0;
    while (s < route.length - 0.15 && t < 25) {
      const [tx, tz] = route.sample(s + 0.65), prev = p.y;
      const delta = Math.min(dt, (route.length - s) / (sprint ? 6.2 : 2.4));
      player.update(delta, Math.atan2(tx - p.x, tz - p.z), 100);
      t += delta;
      const q = route.project(p.x, p.z), g = collision.groundAt(p.x, p.z, p.y);
      s = q.s;
      const station = (p.x - ax) * ux + (p.z - az) * uz;
      if (g.bridge) onDeck++;
      if (player.swimming || g.water || !player.onGround || (station >= 0 && station <= length && !g.bridge))
        throw Error('Ztráta opory: ' + points);
      speed = Math.max(speed, player.speed);
      deviation = Math.max(deviation, q.d);
      step = Math.max(step, Math.abs(g.y - support), Math.abs(p.y - prev));
      support = g.y;
    }
    if (collision.groundAt(p.x, p.z).bridge) throw Error('Cíl stále na desce: ' + points);
    const error = Math.hypot(p.x - points.at(-1)[0], p.z - points.at(-1)[1]);
    return { dt, t, s, error, deviation, step, speed, onDeck, stamina: player.stamina };
  }

  // Celá obálka v místní soustavě člunu včetně fyzikálních kruhů, přídě,
  // zádi i houpání. Projekce při přímé jízdě je sjednocení obdélníků.
  const boat = vehicles.vehicles.find(v => v.kind === 'boat'), root = boat.model.root;
  const model = root.clone();
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  const box = new Box3().setFromObject(model, true);
  const radius = boat.spec.radius;
  const half = Math.max(radius, -box.min.x, box.max.x);
  const reach = Math.max(3.35 + radius, -box.min.z, box.max.z);
  const top = box.max.y + 0.05, bottom = box.min.y - 0.05;
  const channel = [];
  for (let i = -53; i <= 39; i++) {
    const cuts = [-1.5, 0, 1.5].map(n => {
      const p = at(mid + i / 10, n), g = collision.groundAt(...p, -Infinity);
      const floor = ray(p, true);
      if (floor === null || !g.water || g.level !== 0 || terrain.heightAt(...p) >= 0 ||
          collision.resolve(...p, radius, -0.5, 1.5).hit) throw Error('Chybí vodní řez ' + i);
      return floor;
    });
    channel.push({ offset: i / 10, cuts, min: Math.min(...cuts) });
  }
  function sail(direction, initial) {
    const [x, z] = at(mid, -direction * 7.05);
    boat.pos.set(x, 0, z);
    boat.heading = Math.atan2(-direction * uz, direction * ux);
    boat.lean = boat.steerAngle = 0;
    boat.speed = initial;
    let progress = 0, steps = 0, deviation = 0;
    while (progress < 14.1 && steps < 400) {
      vehicles.drive(boat, 0.02);
      const { x: px, z: pz } = boat.pos;
      const d = (px - x) * ux + (pz - z) * uz;
      const next = direction * ((pz - z) * ux - (px - x) * uz);
      if (!(next > progress) || !vehicles.vehicles.includes(boat)) throw Error('Zastavení člunu');
      progress = next;
      steps++;
      deviation = Math.max(deviation, Math.abs(d));
      for (const off of [-3.35, 0, 3.3]) {
        const p = at(mid + d, direction * (progress - 7.05 + off));
        if (collision.resolve(...p, radius, -0.5, 1.5).hit || collision.hitsBridgeNavigation(...p, radius, 0, 3.4))
          throw Error('Kolize obálky člunu');
      }
    }
    return { direction, initial, progress, steps, deviation };
  }

  input.setVirtual('KeyW', 1);
  vehicles.wind.set(0, 0, 0);
  try {
    const trips = [false, true].map(sprint => {
      input.setVirtual('ShiftLeft', Number(sprint));
      return routes.flatMap((points, i) => [points, [...points].reverse()].map(p => walk(p, i === 1 ? 1 / 60 : 0.05, sprint)));
    });
    input.setVirtual('ShiftLeft', 0);
    const boats = [0, 3].flatMap(speed => [-1, 1].map(dir => sail(dir, speed)));
    // Od počátku až za poslední krok (včetně přesahu konců), nikoli jen v polohách středu po 20 ms.
    const extent = Math.max(...boats.map(b => b.progress)) - 7.05 + reach;
    let bed = -Infinity;
    for (let i = -Math.ceil(half * 10); i <= Math.ceil(half * 10); i++) {
      for (let j = -Math.ceil(extent * 10); j <= Math.ceil(extent * 10); j++) {
        const p = at(mid + i / 10, j / 10);
        if (!terrain.isWater(...p) || terrain.waterLevelAt(...p) !== 0) throw Error('Obálka zasahuje břeh');
        bed = Math.max(bed, terrain.heightAt(...p));
      }
    }
    return { fallback: multiDrawFallback.active, forced: multiDrawFallback.forced, neighbours,
      samples, seam, gap, paving, trips, boats, channel, half, reach, extent, top, bottom, bed };
  } finally {
    input.setVirtual('KeyW', 0);
    input.setVirtual('ShiftLeft', 0);
  }
}

const url = gameUrl();
url.searchParams.set('quality', 'medium');
const forced = url.searchParams.get('multidraw') === '0';
const out = `test-results/kampa-park-lavka/${forced ? 'fallback' : 'auto'}/${engine}`;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  let normal;
  for (const outage of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
    const tile = '/ipr-3d/t_-2_0.bin', errors = [];
    let failures = 0;
    if (outage) await page.route('**' + tile, route => { failures++; return route.fulfill({ status: 503 }); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !(outage && m.location().url.endsWith(tile) && m.text().includes('503'))) errors.push(m.text());
    });
    await fixClock(page, [2026, 6, 15]);
    url.searchParams.set('keepbridges', '1');
    await page.goto(url.href);
    await checkRenderer(page);
    await startGame(page, { buttonTimeout: 60000 * T });
    await page.waitForFunction(() => window.game?.started);
    await clearWeather(page);
    await page.evaluate(() => {
      const g = window.game;
      g.time.paused = true;
      g.time.seconds = 13 * 3600;
      g.player.spawn(-970, 263);
    });
    const read = await prepareBudget(page);
    const { ipr } = await read(1);
    assert.deepEqual(ipr.roofs['-2,0'], { lod: !outage, near: !outage });
    assert.equal(failures > 0, outage);
    const r = await page.evaluate(measure, { paths, controls });
    await page.close();
    writeFileSync(out + (outage ? '/503.json' : '/probe.json'), JSON.stringify(r, null, 2) + '\n');
    assert.deepEqual(errors, []);
    if (outage) assert.deepEqual(r, normal);
    else normal = r;
    assert.equal(r.forced, forced);
    if (forced) assert.ok(r.fallback);
    const rounded = JSON.stringify(r.neighbours, (_, v) => typeof v === 'number' ? +v.toFixed(3) : v);
    assert.equal(createHash('sha256').update(rounded).digest('hex'), 'c75d0dfabafc1a48a2941e1bca8c0ffce7a144612dd754c48f7366354b2e1c34');
    assert.ok(r.seam <= 0.12 && r.gap < 0.001);
    assert.ok(Number.isFinite(r.paving) && r.paving > 0, 'Dlažba na nástupu nad deskou');
    for (const [i, runs] of r.trips.entries()) {
      assert.equal(runs.length, 26);
      for (const [j, t] of runs.entries()) {
        assert.ok(t.step <= 0.12 && t.error <= 0.15 && t.deviation < 0.5 && t.onDeck && t.stamina > 0.05 &&
          t.speed > (i ? 6.19 : 2.39), 'Trasa ' + j + ': ' + JSON.stringify(t));
      }
    }
    assert.ok(r.boats.every(b => b.progress >= 14.1 && b.deviation < 0.001));
    assert.ok(Math.abs(r.top - 3.03) < 0.001 && r.bottom > r.bed);
    assert.ok(r.channel.every(c => c.min >= 3.4));
    assert.ok(r.channel.filter(c => Math.abs(c.offset) <= r.half).every(c => c.min >= 3.5999));
    assert.ok(r.channel[0].min >= 3.4076 && r.channel.at(-1).min >= 3.4378);
    console.log({ engine, outage, forced, nahrada: r.fallback, vzorky: r.samples, odchylka: r.gap,
      krok: r.trips.map(runs => Math.max(...runs.map(t => t.step))), dno: r.bed, prujezdy: r.boats });
  }
} finally {
  await browser.close();
}
