// Výchozí režim ověřuje reprodukci závad z 0087860e. --strict požaduje souvislé přechody.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { routes } from '../../tools/ipr-3d/kampa.mjs';
import { checkRenderer, engine, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

async function measure(routes) {
  const { Polyline } = await import('/src/core/util.ts');
  const { Box3, Color, Raycaster, Vector3 } = await import('/node_modules/.vite/deps/three.js');
  const { terrain, collision, player, input, vehicles } = window.game;
  const br = collision.bridges, datum = terrain.waterLevelAsl;
  const boat = vehicles.vehicles.find(v => v.kind === 'boat');
  const bounds = new Box3().setFromObject(boat.model.root, true);
  const boatTop = bounds.max.y - boat.model.root.position.y;
  const need = (condition, message) => { if (!condition) throw new Error(message); };

  // Pevný krok, plyn/chůze vpřed. Přemístění jen na začátku pokusu, dále skutečná fyzika hry.
  function travel(points, kind, run) {
    const path = new Polyline(points.flat()), [x, z, yaw] = path.sample(0);
    const water = kind === 'boat', v = kind === 'foot' ? null : vehicles.vehicles.find(v => v.kind === kind);
    const start = collision.groundAt(x, z, water ? -Infinity : Infinity);
    need(start.water === water && !start.bridge, 'Chybný začátek ' + kind);
    if (kind === 'foot') {
      player.spawn(x, z, yaw);
      player.onGround = true;
      player.swimming = false;
    } else {
      v.pos.set(x, start.level, z);
      v.speed = 3; v.steerAngle = v.lean = 0;
    }
    const pos = (v ?? player).pos;
    let s = 0, onDeck = 0, wet = false, step = 0, deviation = 0, sunk = false;
    let support = start.y, ledge = 0, missedDeck = false, swimming = false;
    for (let i = 0; i < 500 && s < path.length - 0.15; i++) {
      const [tx, tz] = path.sample(s + 1);
      const heading = Math.atan2(tx - pos.x, tz - pos.z), y = pos.y;
      if (v) {
        v.speed = Math.min(v.speed, 4);
        v.heading = heading;
        vehicles.drive(v, 0.05);
        if (!vehicles.vehicles.includes(v)) { wet = sunk = true; break; }
      } else player.update(0.05, heading);
      const proj = path.project(pos.x, pos.z);
      s = proj.s;
      deviation = Math.max(deviation, proj.d);
      if (!water) step = Math.max(step, Math.abs(pos.y - y));
      const g = collision.groundAt(pos.x, pos.z, water ? -Infinity : pos.y);
      if (g.bridge) onDeck++;
      if (!water) {
        if (s >= run && s <= path.length - run && !g.bridge) missedDeck = true;
        if (!v && player.swimming) swimming = true;
        ledge = Math.max(ledge, Math.abs(g.y - support));
        support = g.y;
      }
      wet ||= g.water;
      if (water) need(g.water, 'Člun mimo vodu');
    }
    const trip = { kind, length: path.length, s, deviation, wet, onDeck,
      arrived: !sunk && s >= path.length - 0.15 && deviation < 0.5 };
    return water ? trip : { ...trip, step, ledge, swimming, sunk, missedDeck };
  }

  function probe({ id, x, z, ux, uz, length, width, path, car }) {
    const at = (s, o = 0) => [x + ux * s - uz * o, z + uz * s + ux * o];
    const hw = width / 2, mid = length / 2;
    br.updateVisibility(new Vector3(x, 0, z));
    function ray([x, z], y, dy, far = 8) {
      const cast = new Raycaster(new Vector3(x, y, z), new Vector3(0, dy, 0), 0, far);
      return cast.intersectObject(br.group, true)[0];
    }
    const section = [0, mid, length].map(s => {
      const p = at(s), h = br.deckAt(...p);
      need(h !== null, 'Chybí deska ' + id);
      const hit = ray(p, h + 1, -1);
      need(hit, 'Chybí povrch ' + id);
      const color = new Color().fromBufferAttribute(br.batch.mesh.geometry.attributes.color, hit.face.a);
      return { s, deck: h + datum, terrain: terrain.heightAt(...p) + datum,
        water: terrain.isWater(...p), surface: hit.point.y + datum, color: color.getHexString() };
    });

    // Měříme i šev kolize, který u zaoblených konců neleží na čele kreslené desky.
    const road = new Polyline(path), a = road.project(x, z).s;
    const run = car ? 8 : 6;
    need(a >= run && road.length - a - length >= run, 'Krátké předpolí ' + id);
    const ends = [0, length].map((s, i) => {
      const sign = i ? 1 : -1;
      const origin = a + s;
      const p = d => road.sample(origin + sign * d).slice(0, 2);
      let d = 0;
      while (d < run && br.deckAt(...p(d)) !== null) d += 0.01;
      need(d > 0 && d < run, 'Chybí přechod na souš ' + id);
      const bank = collision.groundAt(...p(d));
      need(!bank.water, 'Čelo nad vodou ' + id);
      const deck = br.deckAt(...p(d - 0.01));
      const h = br.deckAt(...p(1));
      const unsupported = h !== null && !ray(p(1), h + 0.12, -1, 0.24);
      return { distance: d, bank: bank.y + datum, step: deck - bank.y, unsupported,
        approach: terrain.heightAt(...p(run)) + datum };
    });

    // Společný mokrý pás kolmý k ose mostu. Tři řezy u boků a v ose, po 0,1 m od středu.
    const level = terrain.waterLevelAt(...at(mid));
    const gaps = [], corridor = [];
    function free(s) {
      const row = [];
      for (const o of [0, hw - 0.05, 0.05 - hw]) {
        const p = at(s, o), g = collision.groundAt(...p, -Infinity);
        if (!g.water || g.level !== level || terrain.heightAt(...p) >= level ||
            collision.resolve(...p, boat.spec.radius, level - 0.5, 1.5).hit) return false;
        const hit = ray(p, level, 1);
        need(hit, 'Chybí podhled ' + id);
        row.push(hit.distance);
      }
      gaps.push(...row);
      if (Math.abs(s - mid) <= 1.50001) corridor.push(...row);
      return true;
    }
    need(free(mid), 'Neprůchodný střed ' + id);
    const center = gaps[0];
    const spans = [-1, 1].map(sign => {
      let n = 0;
      while ((n + 1) / 10 < mid && free(mid + sign * (n + 1) / 10)) n++;
      return n / 10;
    });
    const under = { level: level + datum, center, spans, min: Math.min(...gaps),
      corridorMin: Math.min(...corridor), boatTop, margin: center - boatTop };
    const points = [road.sample(a - run).slice(0, 2)];
    for (let i = 0; i < road.cum.length; i++) {
      const d = road.cum[i] - a;
      if (d > -run && d < length + run) points.push(path.slice(i * 2, i * 2 + 2));
    }
    points.push(road.sample(a + length + run).slice(0, 2));
    const channel = [at(mid, -hw - 5.5), at(mid, hw + 5.5)];
    const both = (p, kind) => [travel(p, kind, run), travel([...p].reverse(), kind, run)];
    return { id, run, section, ends, under, foot: both(points, 'foot'),
      car: car ? both(points, 'car') : [], boat: both(channel, 'boat') };
  }
  input.axis = (neg, pos) => Number(neg === 'KeyS' && pos === 'KeyW');
  vehicles.wind.set(0, 0, 0);
  return routes.map(probe);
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
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game?.started);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.city.weather.snowCover = g.city.weather.wet = 0;
    g.player.spawn(-970, 147);
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(-970, 147, 300) && !g.world.pendingApply && !g.terrain.uploading;
  }, null, { timeout: 60000 * T });
  const result = await page.evaluate(measure, routes());
  mkdirSync('test-results/ipr-kampa', { recursive: true });
  const report = JSON.stringify(result, (_, v) => typeof v === 'number' ? +v.toFixed(4) : v, 2);
  writeFileSync('test-results/ipr-kampa/' + engine + '.json', report + '\n');
  console.log('Zaměření:', 'test-results/ipr-kampa/' + engine + '.json');
  const failures = [];
  for (const { id, section, ends, under, foot, car, boat } of result) {
    assert.ok(section.every(p => Math.abs(p.deck - p.surface) < 0.12), 'Povrch mimo kolizní desku ' + id);
    assert.ok(boat.every(t => t.arrived && t.wet && !t.onDeck), 'Člun neprojel ' + id);
    assert.ok(under.spans.every(w => w >= 1.5), 'Chybí třímetrový pás ' + id);
    assert.ok(Math.abs(under.boatTop - 2.98) < 0.01);
    if (ends.some(e => e.unsupported || Math.abs(e.step) > 0.12)) failures.push(id + ': napojení desky');
    if (under.corridorMin < under.boatTop + 0.05) failures.push(id + ': nízký podhled');
    for (const trips of [foot, car]) trips.forEach((t, i) => {
      if (!t.arrived || t.wet || t.swimming || !t.onDeck || t.missedDeck || t.ledge > 0.12) {
        failures.push(id + ': ' + (t.kind === 'foot' ? 'pěšky' : 'autem') + (i ? ' B→A' : ' A→B'));
      }
    });
    console.log(id, 'schody', ends.map(e => e.step.toFixed(3)), 'podhled ve středu', under.center.toFixed(3));
  }
  console.log('Neprůchozí nebo nespojité:', failures.join(', ') || 'žádné');
  assert.deepEqual(errors, []);
  if (process.argv.includes('--strict')) {
    assert.deepEqual(failures, [], 'Nejsou splněny podmínky průchodnosti');
  } else {
    // Měřicí test: záměna pádu do vody za úspěšný přechod ani změna známého schodu nesmí projít.
    const [north, park] = result;
    assert.equal(failures.length, 9);
    assert.ok(!north.foot[0].arrived && !north.foot[0].wet && !north.foot[0].onDeck);
    assert.ok(north.foot[1].arrived && north.foot[1].swimming && north.foot[1].missedDeck);
    assert.ok(north.car[0].arrived && !north.car[0].wet && north.car[0].ledge > 1.6);
    assert.ok(north.car[1].sunk && !north.car[1].onDeck);
    assert.ok(!park.foot[0].arrived && park.foot[0].swimming && !park.foot[0].onDeck);
    assert.ok(park.foot[1].arrived && !park.foot[1].wet && park.foot[1].ledge > 2.9);
    const check = (r, a, b, color, gap, span) => {
      assert.ok(Math.abs(r.ends[0].step - a) < 0.02 && Math.abs(r.ends[1].step - b) < 0.02);
      assert.ok(r.ends.every(e => e.unsupported));
      assert.ok(r.section.every(p => p.color === color));
      assert.ok(Math.abs(r.under.center - gap) < 0.01);
      assert.ok(Math.abs(r.under.spans[0] + r.under.spans[1] - span) < 0.11);
    };
    check(north, 0.891, 1.744, '48484a', 1.190, 7.3);
    check(park, 3.006, 0.383, '8a8378', 3.241, 9.2);
  }
} finally {
  await browser.close();
}
