// OSM 28702063: reprodukce na main; --strict pouze s dočasným zapojením, viz IPR-KAMPA-PARK-CHUZE.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { prepareBudget } from '../lib/budgetTiles.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const strict = process.argv.includes('--strict'), outage = process.argv.includes('--outage');
const out = `test-results/kampa-park-chuze/${engine}/${strict ? 'B' : 'A'}${outage ? '-503' : ''}`;
mkdirSync(out, { recursive: true });
const world = file => readFileSync(new URL('../../public/data/world/' + file, import.meta.url));
const { roads } = decodeTile(world('t_-2_0.bin'));
const path = id => Array.from(roads.find(r => r.id === id).p);
const { bridges } = decodeBase(world('base.bin'));
const controls = [27629454, 28702005, 102252345].map(id => {
  const b = bridges.find(r => r.id === id);
  return { id, p: Array.from(b.p) };
});
const route = {
  west: path(28702057), deck: path(28702063), east: path(1234073371),
  northWest: path(297318155), southWest: path(28702060).slice(-4), north: path(884738457).slice(0, 4), south: path(482069109).slice(-4), controls,
};
assert.deepEqual(route.deck, Array.from(bridges.find(b => b.id === 28702063).p));
assert.deepEqual(route.west.slice(-2), route.deck.slice(0, 2));
assert.deepEqual(route.east.slice(0, 2), route.deck.slice(-2));
assert.deepEqual(route.northWest.slice(-2), route.west.slice(2, 4));
assert.deepEqual(route.southWest.slice(-2), route.west.slice(0, 2));
assert.deepEqual(route.north.slice(0, 2), route.east.slice(-2));
assert.deepEqual(route.south.slice(-2), route.east.slice(-2));

async function probe({ west, deck, east, northWest, southWest, north, south, controls }) {
  const { Polyline } = await import('/src/core/util.ts');
  const { Raycaster, Vector3, Box3 } = await import('/node_modules/.vite/deps/three.js');
  const { player, vehicles, collision, input, terrain } = window.game;
  const { bridges } = collision, [ax, az, bx, bz] = deck;
  bridges.updateVisibility(new Vector3(ax, 0, az));
  const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
  const at = (s, n = 0) => [ax + s * ux - n * uz, az + s * uz + n * ux];
  const ray = (x, z, up = false) => {
    const r = new Raycaster(new Vector3(x, up ? 0 : 20, z), new Vector3(0, up ? 1 : -1, 0));
    return r.intersectObject(bridges.group, true)[0]?.point.y ?? null;
  };
  const neighbours = controls.map(({ id, p }) => {
    const line = new Polyline(p);
    const samples = Array.from({ length: 41 }, (_, i) => {
      const [x, z] = line.sample(i * line.length / 40);
      const g = collision.groundAt(x, z);
      return [bridges.deckAt(x, z), ray(x, z), ray(x, z, true), g.y, g.water, collision.resolve(x, z, 0.35, g.y).hit];
    });
    return { id, samples };
  });

  // Shoda skutečné horní plochy a opory mezi parapety, včetně nástupů.
  let coverage = 0, holes = 0, mismatch = 0, fork = 0;
  let maxStep = 0;
  for (let j = -16; j <= 16; j++) {
    let last;
    for (let i = 0; i <= 3060; i++) {
      const [x, z] = at(-6 + i / 100, 1.55 * j / 16);
      const g = collision.groundAt(x, z);
      if (g.water) throw Error('Voda na příčném řezu');
      if (last !== undefined) maxStep = Math.max(maxStep, Math.abs(last - g.y));
      last = g.y;
    }
  }
  for (const n of [-0.65, 0, 0.65]) {
    for (let i = 0; i < (len + 8.4) * 20; i++) {
      const [x, z] = at(-5.775 + i / 20, n), h = bridges.deckAt(x, z), top = ray(x, z);
      if (h === null || top === null) holes++;
      else mismatch = Math.max(mismatch, Math.abs(top - h));
      coverage++;
    }
  }
  for (let i = 27; i <= 63; i++) for (let j = -6; j <= 12; j++) {
    const [x, z] = at(len + i / 10, j / 4);
    if (bridges.deckAt(x, z) !== null || ray(x, z) !== null ||
        collision.resolve(x, z, 0.35, terrain.heightAt(x, z)).hit) fork++;
  }

  const boat = vehicles.vehicles.find(v => v.kind === 'boat'), root = boat.model.root;
  const boatTop = new Box3().setFromObject(root, true).max.y - root.position.y;
  let clearance = Infinity;
  for (let i = -15; i <= 15; i++) for (const n of [-1.5, 0, 1.5]) {
    const [x, z] = at(len / 2 + i / 10, n), g = collision.groundAt(x, z, -Infinity);
    const floor = ray(x, z, true);
    if (floor === null || !g.water || terrain.heightAt(x, z) >= g.level ||
        collision.resolve(x, z, boat.spec.radius, g.level - 0.5, 1.5).hit) throw Error('Přerušený vodní pás');
    clearance = Math.min(clearance, floor - g.level);
  }

  // Jedno umístění před každou jízdou. Dále jen W a směr pohledu, člun z klidu bez řízení.
  function trip(points, water, dt) {
    const line = new Polyline(points.flat()), [x, z, yaw] = line.sample(0);
    const start = collision.groundAt(x, z);
    if (start.water !== water || start.bridge || (!water && collision.resolve(x, z, 0.35, start.y).hit)) throw Error('Start na špatném povrchu');
    if (water) {
      boat.pos.set(x, start.level, z);
      boat.heading = yaw;
      boat.lean = boat.steerAngle = boat.speed = 0;
    } else {
      player.spawn(x, z, yaw);
      player.onGround = true;
      player.swimming = false;
    }
    const p = water ? boat.pos : player.pos;
    let s = 0, steps = 0, wet = false, swim = false, onDeck = 0, missed = 0, deviation = 0;
    let ledge = 0, stride = 0, support = start.y;
    while (s < line.length - 0.15 && steps * dt < 25) {
      const [tx, tz] = line.sample(s + 0.65), prev = p.y;
      if (water) vehicles.drive(boat, dt);
      else player.update(dt, Math.atan2(tx - p.x, tz - p.z));
      steps++;
      const q = line.project(p.x, p.z);
      s = q.s;
      deviation = Math.max(deviation, q.d);
      const g = collision.groundAt(p.x, p.z, water ? -Infinity : p.y);
      wet ||= g.water;
      if (g.bridge) onDeck++;
      if (water) {
        if (!g.water || !vehicles.vehicles.includes(boat)) throw Error('Člun mimo vodu');
      } else {
        const station = (p.x - ax) * ux + (p.z - az) * uz;
        if (station >= 0 && station <= len && !g.bridge) missed++;
        swim ||= player.swimming;
        ledge = Math.max(ledge, Math.abs(g.y - support));
        stride = Math.max(stride, Math.abs(p.y - prev));
        support = g.y;
      }
    }
    return { dt, length: line.length, s, steps, wet, swim, onDeck, missed, deviation, ledge, stride,
      arrived: s >= line.length - 0.15 && Math.hypot(p.x - points.at(-1)[0], p.z - points.at(-1)[1]) <= 0.15 && deviation < 0.5 };
  }
  const both = (p, water = false, dt = 0.05) => [trip(p, water, dt), trip([...p].reverse(), water, dt)];
  const end = (p, d) => new Polyline(p).sample(d).slice(0, 2);
  const back = (p, d) => end(p, new Polyline(p).length - d);
  const approach = [back(southWest, 4), west.slice(0, 2), west.slice(2, 4), at(0), at(len), east.slice(-2)];
  const axis = [back(west, 6), at(0), at(len), end(east, 6)];
  vehicles.wind.set(0, 0, 0);
  input.setVirtual('KeyW', 1);
  try {
    // Konec 297318155 leží ve fasádě domu. Běžný start půl metru od ní;
    // nesplnitelný cíl 4 m za křižovatkou měříme navíc, nikoli jako úspěch.
    const door = d => [back(northWest, d), ...approach.slice(2), back(south, 4)];
    const foot = [...both(axis), ...both(axis, false, 1 / 60),
      ...both([...approach, end(north, 4)]), ...both([...approach, back(south, 4)]),
      ...both(door(new Polyline(northWest).length - 0.5)),
      ...[-0.45, 0.45].flatMap(n => both([at(-6, n), at(len + 6, n)]))];
    const blocked = trip(door(4).reverse(), false, 0.05);
    const water = both([at(len / 2, -7.05), at(len / 2, 7.05)], true, 0.02);
    return { foot, blocked, water, boatTop, clearance, coverage, maxStep, holes, mismatch, fork, neighbours };
  } finally { input.setVirtual('KeyW', 0); }
}

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [], tile = '/ipr-3d/t_-2_0.bin';
  let failures = 0;
  if (outage) await page.route('**' + tile, route => { failures++; return route.fulfill({ status: 503 }); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(outage && m.location().url.endsWith(tile) && m.text().includes('503'))) errors.push(m.text());
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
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
    g.city.weather.snowCover = g.city.weather.wet = 0;
    g.player.spawn(-970, 263);
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  const read = await prepareBudget(page);
  const { ipr } = await read(1);
  console.log('IPR', ipr.roofs['-2,0'], '503:', failures);
  assert.deepEqual(ipr.roofs['-2,0'], { lod: !outage, near: !outage });
  assert.equal(failures > 0, outage);
  if (!outage) for (const [name, eye, target] of [
    ['zapad', [-995, 4.7, 255], [-988, 5, 255.4]],
    ['vychod', [-964, 5, 256.8], [-971, 3.75, 256.4]],
    ['voda', [-979, 1.4, 249], [-979, 3, 256]],
    ['bok', [-988, 6, 248], [-990, 4, 255]],
  ]) {
    await page.evaluate(async ([eye, target]) => {
      const g = window.game;
      g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...target); };
      await g.waitSim(0.35);
    }, [eye, target]);
    await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 90 });
  }
  const r = await page.evaluate(probe, route);
  const json = JSON.stringify(r, null, 2);
  writeFileSync(out + '/probe.json', json + '\n');
  const { foot, water, clearance, boatTop, neighbours, holes, mismatch, fork } = r;
  const digest = createHash('sha256').update(JSON.stringify(neighbours, (_, v) => typeof v === 'number' ? +v.toFixed(3) : v)).digest('hex');
  console.log({ maxStep: r.maxStep, holes, mismatch, fork, clearance, boatTop, digest });
  console.table(foot);
  console.table(water);
  assert.deepEqual(errors, []);
  // Otisk 3 × 41 řezů kontrolních mostů na 3cf95240, výšky na milimetry.
  assert.equal(digest, 'c75d0dfabafc1a48a2941e1bca8c0ffce7a144612dd754c48f7366354b2e1c34');
  assert.ok(water.every(t => t.arrived && t.wet && !t.onDeck));
  assert.ok(Math.abs(boatTop - 2.98) < 0.01 && clearance >= boatTop + 0.05);
  assert.equal(fork, 0);
  assert.ok(!r.blocked.arrived && Math.abs(r.blocked.s - 40.00284) < 0.001, 'Změna kolize před fasádou');
  if (strict) {
    assert.ok(!r.blocked.wet && !r.blocked.swim && !r.blocked.missed && r.blocked.ledge <= 0.12 && r.blocked.stride <= 0.12);
    assert.ok(r.maxStep <= 0.12);
    assert.equal(holes, 0);
    assert.ok(mismatch < 0.001);
    assert.ok(foot.every(t => t.arrived && !t.wet && !t.swim && t.onDeck && !t.missed && t.ledge <= 0.12 && t.stride <= 0.12));
  } else {
    assert.ok(!foot[0].arrived && foot[0].swim && !foot[0].onDeck && foot[0].missed);
    assert.ok(foot[1].arrived && foot[1].ledge > 2.9);
  }
} finally { await browser.close(); }
