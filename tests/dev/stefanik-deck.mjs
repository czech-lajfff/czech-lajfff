// Dev server. Bez přepínače generátor nad živým terénem a diagnostika A.
// --integrace kontroluje i skutečnou dávku a jízdy ve zkušební kopii B.
// --snimky pořídí stejné čtyři pohledy na právě spuštěnou variantu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { shootViews } from './lib/fixed-views.mjs';

const integrated = process.argv.includes('--integrace');
if (process.argv.includes('--snimky')) {
  const view = (name, x, y, z, tx, tz, pitch) => [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, 0, y];
  await shootViews({
    views: [
      view('jih', 432, 9.3, -604, 400, -795, 0.03),
      view('sever', 384, 16.3, -901, 409, -750, 0.15),
      view('reka', 311, 4.5, -753, 416, -742, 0.02),
      view('podjezd', 357, 6.6, -863, 425, -874, 0.01),
    ],
    states: [{ label: integrated ? 'B' : 'A', date: '2026-06-15', hour: 13 }],
    cols: 2, out: 'test-results/stefanik-deck/' + engine + (integrated ? '-B' : '-A'),
  });
}

async function measure() {
  const { stefanikAxis: axis, stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { stefanikDeck, STEFANIK_THICKNESS } = await import('/src/world/stefanikDeck.ts');
  const { Color, Ray, Vector3 } = await import('/node_modules/three/build/three.core.js');
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const { world, terrain, collision, player, vehicles, input } = window.game;
  const { bridges } = collision;
  const profile = stefanikProfile(terrain);
  const deck = stefanikDeck(profile);
  const batch = bridges.batch.mesh;
  const inside = (x, z) => profile.deckAt(x, z) !== null;

  // Shoda skutečných trojúhelníků (včetně orientace), nikoli jen výška deckAt.
  function triangle(g, i) {
    return [0, 1, 2].map(j => new Vector3().fromBufferAttribute(g.attributes.position, g.index.getX(i + j)));
  }
  const key = points => points.map(v => v.toArray().join(',')).join('/');
  const proposed = new Map();
  for (let i = 0; i < deck.index.count; i += 3) {
    const points = triangle(deck, i);
    proposed.set(key(points), points);
  }
  const full = [];
  // Barva deckGeo odlišuje zbylé původní kvádry od podpěr a asfaltu.
  const concrete = new Color('#8a8378');
  function compare(lod) {
    const missing = new Set(proposed.keys());
    let duplicates = 0, old = 0;
    for (const cell of bridges.cells) {
      if (cell[lod] < 0) continue;
      const { indexStart, indexCount } = batch.getGeometryRangeAt(cell[lod]);
      const g = batch.geometry, pos = g.attributes.position;
      for (let i = indexStart; i < indexStart + indexCount; i += 3) {
        const first = g.index.getX(i);
        if (Math.abs(pos.getX(first) - 406) > 125 || Math.abs(pos.getZ(first) + 753) > 200) continue;
        const pts = triangle(g, i), id = key(pts);
        if (lod === 'fullId') full.push(pts);
        if (proposed.has(id)) {
          if (!missing.delete(id)) duplicates++;
        } else {
          const color = g.attributes.color;
          if (Math.abs(color.getX(first) - concrete.r) < 1e-6 && Math.abs(color.getY(first) - concrete.g) < 1e-6 &&
              Math.abs(color.getZ(first) - concrete.b) < 1e-6 && pts.some(v => inside(v.x, v.z))) old++;
        }
      }
    }
    return { missing: missing.size, duplicates, old };
  }
  const lods = [compare('fullId'), compare('farId')];
  const segments = new Set([...bridges.grid.values()].flat().filter(s => inside((s.ax + s.bx) / 2, (s.az + s.bz) / 2)));
  const named = bridges.named.filter(w => w.name === 'Štefánikův most').length;
  // Kontrolní otisk kolizních hran pilířů v mm; nezahrnout jejich výšku.
  const walls = bridges.walls.filter(w => {
    const s = axis.station(w.ax, w.az);
    return s > 40 && s < 250 && Math.abs(axis.lateral(w.ax, w.az)) < 30;
  });
  let hash = 2166136261;
  for (const w of walls) for (const n of [w.ax, w.az, w.bx, w.bz]) hash = Math.imul(hash ^ Math.round(n * 1000), 16777619);

  const ray = new Ray(), hit = new Vector3();
  function firstHit(faces, x, z, dy) {
    ray.origin.set(x, dy > 0 ? -10 : 30, z);
    ray.direction.set(0, dy, 0);
    let distance = Infinity;
    for (const [a, b, c] of faces) if (ray.intersectTriangle(a, b, c, true, hit)) {
      distance = Math.min(distance, dy * (hit.y - ray.origin.y));
    }
    return ray.origin.y + dy * distance;
  }

  // Čtyři skutečné jízdy po úsecích OSM. Jen na startu zvolit dolní patro
  // (addVehicle jinak implicitně vybere nejvyšší), pak běžné drive bez zásahů.
  vehicles.grip = 1;
  vehicles.wind.set(0, 0, 0);
  const lower = [];
  const roads = world.tiles.get('0,-2').data.roads;
  for (const id of [141493831, 106516483]) {
    const { p } = roads.find(r => r.id === id);
    if (p.length !== 4) throw Error('Změněná spodní silnice ' + id);
    for (const start of [0, 2]) {
      const x = p[start], z = p[start + 1], dx = p[2 - start] - x, dz = p[3 - start] - z;
      const length = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
      let samples = 0, gaps = 0, error = 0, clearance = Infinity, wrong = 0, jump = 0;
      let y = terrain.heightAt(x, z);
      const n = Math.ceil(length * 4);
      for (let i = 0; i <= n; i++) {
        const px = x + dx * i / n, pz = z + dz * i / n;
        const ground = collision.groundAt(px, pz, y);
        jump = Math.max(jump, Math.abs(ground.y - y));
        y = ground.y;
        if (ground.bridge || ground.water) wrong++;
        const h = profile.deckAt(px, pz);
        if (h === null) continue;
        samples++;
        const bottom = firstHit(proposed.values(), px, pz, 1);
        const top = firstHit(proposed.values(), px, pz, -1);
        error = Math.max(error, Math.abs(h - top), Math.abs(h - STEFANIK_THICKNESS - bottom));
        const actual = firstHit(full, px, pz, 1);
        if (!Number.isFinite(actual)) { gaps++; continue; }
        clearance = Math.min(clearance, actual - terrain.heightAt(px, pz));
      }

      player.spawn(x, z, yaw, -Infinity);
      const v = new Vehicle('car', x, z, yaw, '#464646');
      vehicles.addVehicle(v);
      v.pos.y = terrain.heightAt(x, z);
      v.paid = true;
      vehicles.enter(v);
      let step = 0, offset = 0, distance = 0;
      for (let k = 0; k < 250 && distance < length - 0.4; k++) {
        input.setVirtual('KeyW', v.speed < 8 ? 1 : 0);
        const before = v.pos.y;
        vehicles.drive(v, 0.05);
        if (vehicles.current !== v) throw Error('Přerušená jízda ' + id);
        const ground = collision.groundAt(v.pos.x, v.pos.z, v.pos.y);
        if (ground.bridge || ground.water) wrong++;
        step = Math.max(step, Math.abs(v.pos.y - before));
        distance = ((v.pos.x - x) * dx + (v.pos.z - z) * dz) / length;
        offset = Math.max(offset, Math.abs((v.pos.x - x) * dz - (v.pos.z - z) * dx) / length);
      }
      input.setVirtual('KeyW', 0);
      vehicles.current = null;
      vehicles.removeVehicle(v);
      player.mode = 'foot';
      lower.push({ id, start, samples, gaps, error, clearance, wrong, jump, step, offset, distance, done: distance >= length - 0.4 });
    }
  }
  return { triangles: proposed.size, named, walls: walls.length, hash: hash >>> 0, lods, segments: segments.size, lower };
}

const browser = await launchBrowser({ longRun: true });
console.log(describe(browser));
async function run(outage) {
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
  const result = await page.evaluate(measure);
  await page.close();
  console.log(JSON.stringify({ outage, failed, ...result }, (_, v) => typeof v === 'number' ? +v.toFixed(5) : v));
  assert.deepEqual(errors, []);
  if (outage) assert.ok(failed > 0);
  assert.equal(result.named, 6);
  assert.equal(result.walls, 176);
  assert.equal(result.hash, 95401113);
  assert.ok(result.triangles > 0);
  for (const road of result.lower) {
    assert.ok(road.samples >= 90 && road.error < 0.02);
    if (integrated) {
      assert.ok(road.done && !road.wrong && road.offset < 0.5);
      assert.ok(!road.gaps && road.clearance > 3.9 && road.jump < 0.1 && road.step < 0.1);
    }
  }
  if (integrated) {
    for (const lod of result.lods) assert.deepEqual(lod, { missing: 0, duplicates: 0, old: 0 });
    assert.equal(result.segments, 0);
  }
  return result;
}

try {
  const live = await run(false);
  assert.deepEqual(await run(true), live);
} finally {
  await browser.close();
}
