// Nezměněná hra, pouze 28702063. Podmínky pohybu jako v ipr-kampa.mjs (#586).
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { parkRoute } from '../../tools/ipr-3d/kampa-park.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

async function measure({ path, length, width, osm }) {
  const { Polyline } = await import('/src/core/util.ts');
  const { Box3, Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const { terrain, collision, player, input, vehicles } = window.game;
  const bridges = collision.bridges, datum = terrain.waterLevelAsl;
  const boat = vehicles.vehicles.find(v => v.kind === 'boat');
  const root = boat.model.root;
  const boatTop = new Box3().setFromObject(root, true).max.y - root.position.y;
  const line = new Polyline(path), a = line.cum[1];
  const sample = s => line.sample(a + s).slice(0, 2);
  const [ax, az, bx, bz] = path.slice(2, 6);
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  const at = (s, n) => [ax + s * ux - n * uz, az + s * uz + n * ux];
  const mid = length / 2, level = terrain.waterLevelAt(...at(mid, 0));
  bridges.updateVisibility(new Vector3(ax, 0, az));

  // Příčný rozsah kolizní desky a výška na obou přístupech; nikoliv volná šířka mezi parapety.
  const ends = [-1, 1].map(sign => {
    const s = sign < 0 ? 0 : length;
    const cross = n => {
      // Rovnoběžky s přístupem až k poslednímu centimetru kolizního přesahu.
      const [x, z] = sample(s + sign);
      const u = (x - sample(s)[0]) * sign, v = (z - sample(s)[1]) * sign;
      const pos = i => [x + u * sign * (i / 100 - 1) - n * v, z + v * sign * (i / 100 - 1) + n * u];
      const deck = i => bridges.deckAt(...pos(i));
      let i = 0;
      while (i < 600 && deck(i) !== null) i++;
      if (i === 0 || i === 600) throw new Error('Chybí přechod');
      const bank = collision.groundAt(...pos(i));
      const approach = terrain.heightAt(...pos(600)) + datum;
      return { distance: i / 100, bank: bank.y + datum, water: bank.water, step: deck(i - 1) - bank.y, approach };
    };
    const strip = Array.from({ length: 33 }, (_, i) => cross((i - 16) * width / 32));
    const range = key => [Math.min(...strip.map(p => p[key])), Math.max(...strip.map(p => p[key]))];
    const span = dir => {
      let j = 0;
      while (j < 300 && bridges.deckAt(...at(s, dir * (j + 1) / 100)) !== null) j++;
      return j / 100;
    };
    return { s, span: [span(-1), span(1)], deck: bridges.deckAt(...sample(s)) + datum, ...strip[16],
      strip: { step: range('step'), approach: range('approach'), wet: strip.filter(p => p.water).length } };
  });

  // První překážka z obou stran středu. Samotné projetí člunu podhled netestuje.
  function clearance(s) {
    let min = Infinity;
    for (const n of [0, width / 2 - 0.05, 0.05 - width / 2]) {
      const [x, z] = at(s, n), g = collision.groundAt(x, z, -Infinity);
      if (!g.water || g.level !== level || terrain.heightAt(x, z) >= level ||
          collision.resolve(x, z, boat.spec.radius, level - 0.5, 1.5).hit) return null;
      const ray = new Raycaster(new Vector3(x, level, z), new Vector3(0, 1, 0), 0, 8);
      const [hit] = ray.intersectObject(bridges.group, true);
      if (!hit) throw new Error('Chybí podhled');
      min = Math.min(min, hit.distance);
    }
    return min;
  }
  const center = clearance(mid);
  let min = center, corridor = center;
  const spans = [-1, 1].map(dir => {
    for (let i = 1; i / 10 < mid; i++) {
      const h = clearance(mid + dir * i / 10);
      if (h === null) return (i - 1) / 10;
      min = Math.min(min, h);
      if (i <= 15) corridor = Math.min(corridor, h);
    }
    throw new Error('Chybí břeh');
  });

  input.axis = (neg, pos) => Number(neg === 'KeyS' && pos === 'KeyW');
  vehicles.wind.set(0, 0, 0);
  function trip(points, water) {
    const route = new Polyline(points.flat()), [x, z, yaw] = route.sample(0);
    const start = collision.groundAt(x, z, water ? -Infinity : Infinity);
    if (start.water !== water || start.bridge) throw new Error('Nevhodný start');
    if (water) {
      boat.pos.set(x, start.level, z);
      boat.speed = 3;
      boat.lean = boat.steerAngle = 0;
    } else {
      player.spawn(x, z, yaw);
      player.onGround = true;
      player.swimming = false;
    }
    const p = water ? boat.pos : player.pos;
    let s = 0, deviation = 0, wet = false, swimming = false, missedDeck = false, onDeck = 0;
    let support = start.y, ledge = 0, steps = 0;
    while (steps < 500 && s < route.length - 0.15) {
      steps++;
      const [tx, tz] = route.sample(s + 1), yaw = Math.atan2(tx - p.x, tz - p.z);
      if (water) {
        boat.heading = yaw;
        boat.speed = Math.min(boat.speed, 4);
        vehicles.drive(boat, 0.05);
        if (!vehicles.vehicles.includes(boat)) throw new Error('Ztracený člun');
      } else player.update(0.05, yaw);
      const q = route.project(p.x, p.z);
      s = q.s;
      deviation = Math.max(deviation, q.d);
      const g = collision.groundAt(p.x, p.z, water ? -Infinity : p.y);
      if (water && !g.water) throw new Error('Člun mimo vodu');
      wet ||= g.water;
      if (g.bridge) onDeck++;
      if (!water) {
        swimming ||= player.swimming;
        missedDeck ||= s >= 6 && s <= route.length - 6 && !g.bridge;
        ledge = Math.max(ledge, Math.abs(g.y - support));
        support = g.y;
      }
    }
    return { length: route.length, s, steps, deviation, wet, swimming, missedDeck, onDeck, ledge,
      arrived: s >= route.length - 0.15 && deviation < 0.5 };
  }
  const both = (p, water) => [trip(p, water), trip([...p].reverse(), water)];
  return { osm, ends, under: { spans, center, min, corridor, boatTop, level: level + datum },
    foot: both([sample(-6), [ax, az], [bx, bz], sample(length + 6)], false),
    boat: both([at(mid, -width / 2 - 5.5), at(mid, width / 2 + 5.5)], true) };
}

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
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
    g.city.weather.snowCover = g.city.weather.wet = 0;
    g.player.spawn(-970, 256);
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(-970, 256, 300) && !g.world.pendingApply && !g.terrain.uploading;
  }, null, { timeout: 60000 * T });
  const result = await page.evaluate(measure, parkRoute());
  const { ends, under, foot, boat } = result;
  mkdirSync('test-results/kampa-park', { recursive: true });
  const report = JSON.stringify(result, (_, v) => typeof v === 'number' ? +v.toFixed(4) : v, 2);
  writeFileSync('test-results/kampa-park/' + engine + '.json', report + '\n');
  console.log(engine, 'schody', ends.map(e => e.step), 'profil', under);
  assert.deepEqual(errors, []);
  assert.ok(boat.every(t => t.arrived && t.wet && !t.onDeck));
  assert.ok(under.spans.every(w => w >= 1.5) && under.spans[0] + under.spans[1] >= 9.2 - 1e-6);
  assert.ok(Math.abs(under.boatTop - 2.98) < 0.01 && under.corridor >= under.boatTop + 0.05);
  assert.ok(ends.every(e => !e.water && e.span.every(w => w >= 1.55)));
  if (process.argv.includes('--strict')) {
    assert.ok(ends.every(e => !e.strip.wet && e.strip.step.every(h => Math.abs(h) <= 0.12)), 'Schod na nástupu');
    assert.ok(foot.every(t => t.arrived && !t.wet && !t.swimming && t.onDeck && !t.missedDeck && t.ledge <= 0.12));
  } else {
    // Reprodukce závady, nikoli souhlas s průchodností.
    assert.ok(Math.abs(ends[0].step - 3.006) < 0.02 && Math.abs(ends[1].step - 0.383) < 0.02);
    assert.ok(!foot[0].arrived && foot[0].swimming && !foot[0].onDeck && foot[0].missedDeck);
    assert.ok(foot[1].arrived && !foot[1].wet && foot[1].onDeck && foot[1].ledge > 2.9);
  }
} finally {
  await browser.close();
}
