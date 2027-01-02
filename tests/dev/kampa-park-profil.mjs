// Doplněk k nezměněným zkouškám #698 a #704. --strict jen v kopii s profilem.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { prepareBudget } from '../lib/budgetTiles.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const strict = process.argv.includes('--strict'), outage = process.argv.includes('--outage');
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const forced = url.searchParams.get('multidraw') === '0';
const out = `test-results/kampa-park-profil/${forced ? 'fallback' : 'auto'}/${engine}/${strict ? 'B' : 'A'}${outage ? '-503' : ''}`;
mkdirSync(out, { recursive: true });

async function measure(paths) {
  const { Polyline } = await import('/src/core/util.ts');
  const { RAMP_SLOPE } = await import('/src/world/Bridges.ts');
  const { parkProfile, depthLimits, bankSection } = await import('/tools/ipr-3d/kampa-park-profil.mjs');
  const { Vector3, Raycaster } = await import('/node_modules/.vite/deps/three.js');
  const { input, player, terrain, collision, multiDrawFallback } = window.game;
  const { bridges } = collision;
  const [ax, az, bx, bz] = paths[28702063];
  const length = Math.hypot(bx - ax, bz - az), mid = length / 2;
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  const at = (s, n = 0) => [ax + s * ux - n * uz, az + s * uz + n * ux];
  const span = { ax, az, bx, bz, hw: 1.55 };
  const plan = parkProfile(28702063, span, terrain, RAMP_SLOPE);
  const { knots } = plan;
  const first = knots[0][1], last = knots.at(-1)[1];
  const level = terrain.waterLevelAt(...at(mid));
  const banks = [knots[0][0], 0, length, knots.at(-1)[0]].map(s => bankSection(span, terrain, s));
  const limits = [];
  for (const [left, right, clearance] of [[1.5, 1.5, 3.03], [5.3, 3.9, 3.03], [5.3, 3.9, 3.4]]) {
    for (const slope of [0.10, RAMP_SLOPE]) {
      const input = { length, first, last, slope, left, right, required: level + clearance };
      limits.push({ slope, left, right, clearance, ...depthLimits(input) });
    }
  }

  bridges.updateVisibility(new Vector3(ax, 0, az));
  function ray(p, up = false) {
    const [x, z] = p;
    const r = new Raycaster(new Vector3(x, up ? level : 12, z), new Vector3(0, up ? 1 : -1, 0));
    return r.intersectObject(bridges.group, true)[0]?.point.y ?? null;
  }
  function section(s) {
    const p = at(s);
    return { s, terrain: terrain.heightAt(...p), water: terrain.isWater(...p),
      deck: bridges.deckAt(...p), top: ray(p), bottom: ray(p, true) };
  }
  const sections = [-5.799, 0, knots[1][0], mid, knots[2][0], length, length + 2.599].map(section);
  const channel = [];
  for (let i = -53; i <= 39; i++) {
    const s = mid + i / 10;
    const samples = [-1.5, 0, 1.5].map(n => {
      const p = at(s, n), y = ray(p, true);
      if (y === null || !terrain.isWater(...p) || terrain.waterLevelAt(...p) !== level) throw Error('Chybí vodní řez');
      return y - level;
    });
    channel.push({ offset: i / 10, h: Math.min(...samples) });
  }

  // Podél skutečných větví, ne jen na prodloužené ose. Od fasády ponechat 0,5 m jako #704.
  const path = id => new Polyline(paths[id]);
  const xy = (line, s) => line.sample(s).slice(0, 2);
  const west = path(28702057), east = path(1234073371);
  const forks = [297318155, 28702060, 884738457, 482069109].map(id => {
    const line = path(id), distance = Math.min(4, line.length - 0.5);
    const point = d => xy(line, id === 884738457 ? d : line.length - d);
    let blocked = 0, covered = 0, wet = 0, step = 0, prev;
    for (let k = 0; k <= 80; k++) {
      const p = point(distance * k / 80), g = collision.groundAt(...p);
      if (bridges.deckAt(...p) !== null || ray(p) !== null) covered++;
      if (collision.resolve(...p, 0.35, g.y).hit) blocked++;
      if (g.water) wet++;
      if (k) step = Math.max(step, Math.abs(prev - g.y));
      prev = g.y;
    }
    return { id, end: point(distance), blocked, covered, wet, step };
  });

  // W + levý Shift, vždy plná výdrž na startu, bez doplňování za běhu.
  const skills = { ...player.skills };
  function sprint(points, dt) {
    const line = new Polyline(points.flat()), [x, z, yaw] = line.sample(0);
    const start = collision.groundAt(x, z);
    if (start.water || start.bridge || collision.resolve(x, z, 0.35, start.y).hit) throw Error('Neplatný start');
    player.spawn(x, z, yaw);
    player.swimming = false;
    player.onGround = true;
    player.skills = { ...skills };
    player.stamina = 1;
    const p = player.pos;
    let s = 0, deviation = 0, ledge = 0, stride = 0, speed = 0, t = 0;
    let wet = false, missed = 0, support = start.y, deck = 0;
    while (s < line.length - 0.15 && t < 25) {
      const [tx, tz] = line.sample(s + 0.65), y = p.y;
      const delta = Math.min(dt, (line.length - s) / 6.2);
      player.update(delta, Math.atan2(tx - p.x, tz - p.z));
      t += delta;
      const q = line.project(p.x, p.z), g = collision.groundAt(p.x, p.z, p.y);
      s = q.s;
      const station = (p.x - ax) * ux + (p.z - az) * uz;
      if (g.bridge) deck++;
      else if (station >= 0 && station <= length) missed++;
      wet ||= g.water || player.swimming;
      deviation = Math.max(deviation, q.d);
      speed = Math.max(speed, player.speed);
      ledge = Math.max(ledge, Math.abs(g.y - support));
      stride = Math.max(stride, Math.abs(p.y - y));
      support = g.y;
    }
    const error = Math.hypot(p.x - points.at(-1)[0], p.z - points.at(-1)[1]);
    return { dt, t, s, error, deviation, ledge, stride, speed, wet, missed, deck, stamina: player.stamina };
  }

  const [door, sw, north, south] = forks.map(f => f.end);
  const cross = [xy(west, west.cum[1]), at(0), at(length), xy(east, east.length)];
  const axis = [xy(west, west.length - 6), at(0), at(length), xy(east, 6)];
  const routes = [axis, axis, [sw, xy(west, 0), ...cross, north], [sw, xy(west, 0), ...cross, south],
    [door, ...cross, south], ...[-0.45, 0.45].map(n => [at(-6, n), at(length + 6, n)])];
  input.setVirtual('KeyW', 1);
  input.setVirtual('ShiftLeft', 1);
  try {
    const runs = routes.flatMap((points, i) => [points, [...points].reverse()].map(p => sprint(p, i === 1 ? 1 / 60 : 0.05)));
    return { active: multiDrawFallback.active, forced: multiDrawFallback.forced, banks, knots, limits, sections, channel, forks, runs };
  } finally {
    input.setVirtual('ShiftLeft', 0);
    input.setVirtual('KeyW', 0);
  }
}

const { roads } = decodeTile(readFileSync('public/data/world/t_-2_0.bin'));
const paths = Object.fromEntries([28702063, 28702057, 1234073371, 297318155, 28702060, 884738457, 482069109]
  .map(id => [id, Array.from(roads.find(r => r.id === id).p)]));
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
  console.log('IPR', ipr.roofs['-2,0'], '503:', failures);
  assert.deepEqual(ipr.roofs['-2,0'], { lod: !outage, near: !outage });
  assert.equal(failures > 0, outage);
  const result = await page.evaluate(measure, paths);
  writeFileSync(out + '/probe.json', JSON.stringify(result, null, 2) + '\n');
  const { runs, forks, sections, channel } = result;
  console.table(sections);
  console.table(forks);
  console.table(runs);
  assert.deepEqual(errors, []);
  assert.equal(result.forced, forced);
  if (forced) assert.ok(result.active);
  assert.equal(runs.length, 14);
  assert.ok(forks.every(f => !f.covered && !f.wet && !f.blocked && f.step <= 0.12));
  if (strict) {
    assert.ok(sections.every(p => p.deck !== null && p.top !== null && p.bottom !== null &&
      Math.abs(p.deck - p.top) < 0.001 && Math.abs(p.top - p.bottom - 0.6) < 0.001));
    assert.ok(channel.every(p => p.h >= 3.4));
    assert.ok(channel.filter(p => Math.abs(p.offset) <= 1.5).every(p => Math.abs(p.h - 3.6) < 0.001));
    assert.ok(runs.every(r => r.error <= 0.15 && r.deviation < 0.5 && !r.wet && !r.missed && r.deck &&
      r.speed > 6.19 && r.stamina > 0.05 && r.ledge <= 0.12 && r.stride <= 0.12));
  } else {
    assert.ok(runs[0].wet && runs[0].missed && runs[1].ledge > 2.9);
    assert.ok(Math.abs(Math.min(...channel.map(p => p.h)) - 2.773) < 0.001);
  }
} finally {
  await browser.close();
}
