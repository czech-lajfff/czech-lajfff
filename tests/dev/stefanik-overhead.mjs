// Dev server, vyhrazená kopie hry. Záměna pouze v zavírané stránce,
// nikoliv změna Bridges, geometrie mostu nebo dat na disku.
// --prisne navíc vyžaduje plynulý model i při přeskoku mezi souběžnými
// dráty přímé linky 17 a přes celý navazující úsek na DMR.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

export async function installTrial() {
  const { stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { stefanikApproaches } = await import('/src/world/stefanikApproaches.ts');
  const { TramOverhead } = await import('/src/transit/tramOverhead.ts');
  const { collision: { bridges }, terrain, transitSys: sys } = window.game;
  const old = bridges.deckAt.bind(bridges);
  const { deckAt } = stefanikProfile(terrain);
  // Náhrada výškového dotazu #600. Vedení musí vzniknout až POTÉ.
  bridges.deckAt = (x, z) => deckAt(x, z) ?? old(x, z);
  sys.group.remove(sys.overhead.group);
  sys.overhead = new TramOverhead(sys.overhead.ctx, stefanikApproaches({ stefanikDeckAt: deckAt }));
  sys.group.add(sys.overhead.group);
}

async function measure() {
  const { stefanikAxis: axis, stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { CONTACT_HEIGHT } = await import('/src/transit/tramWireHeight.ts');
  const { collision, terrain, player, transitSys: sys, world } = window.game;
  const { overhead } = sys;
  const { deckAt } = stefanikProfile(terrain);
  const tile = world.tiles.get('0,-2');
  // Skutečné konce silnic, po čtvrt metru s předchozím y, ne s +∞.
  const lower = [];
  for (const id of [141493831, 106516483]) {
    const { p } = tile.data.roads.find(r => r.id === id);
    if (p.length !== 4) throw Error('Změněná spodní silnice ' + id);
    for (const side of [0, 2]) {
      const x = p[side], z = p[side + 1], dx = p[2 - side] - x, dz = p[3 - side] - z;
      const n = Math.ceil(Math.hypot(dx, dz) * 4);
      let y = terrain.heightAt(x, z), jump = 0, wrong = 0;
      for (let i = 0; i <= n; i++) {
        const g = collision.groundAt(x + dx * i / n, z + dz * i / n, y);
        if (g.bridge || g.water) wrong++;
        jump = Math.max(jump, Math.abs(y - g.y));
        y = g.y;
      }
      lower.push({ id, side, wrong, jump });
    }
  }

  // Vzdálenost středu horní plochy smýkadla od skutečného drátu,
  // ne od převěsu ani od výpočtu výšky v GTFS. Kamera sleduje vůz.
  function contact(p, heading) {
    let best = Infinity;
    const sx = Math.sin(heading), sz = Math.cos(heading);
    for (const segments of overhead.nearby.values()) for (const { a, b } of segments) {
      const dx = b[0] - a[0], dz = b[2] - a[2], d2 = dx * dx + dz * dz;
      if (!d2 || (sx * dx + sz * dz) ** 2 < 0.7 * d2) continue;
      const x = p.x - a[0], z = p.z - a[2];
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / d2));
      best = Math.min(best, Math.hypot(x - dx * t, z - dz * t, p.y + CONTACT_HEIGHT - a[1] - (b[1] - a[1]) * t));
    }
    return best;
  }

  // Čtyři směry jako v testu #600 a přímo po nábřeží (i přes šev x = 500),
  // tentokrát jeden vůz po druhém a dráty v blízkém detailu po celé dráze včetně obou přechodů.
  const trams = [], used = new Set();
  for (const car of [...sys.cars]) {
    if (car.kind !== 'tram' || !sys.lineActive(car.line)) continue;
    const { track, stopS, route } = car.line;
    const straight = route.short === '17';
    const { s, d } = track.project(...axis.point(straight ? 274 : 143, 0));
    if (d > (straight ? 6 : 4)) continue;
    const sign = straight ? Math.sign(axis.lateral(...track.sample(s + 50)))
      : Math.sign(axis.station(...track.sample(s + 5)) - 143);
    const turn = straight ? 0 : Math.sign(axis.lateral(...track.sample(s + sign * 170)));
    const half = straight ? 145 : 190;
    const key = sign + '/' + turn;
    if (used.has(key)) continue;
    used.add(key);
    sys.cars.splice(0, sys.cars.length, car);
    car.s = s - half;
    car.speed = car.dwell = 0;
    car.stoppedAt = -1;
    car.next = stopS.findIndex(stop => stop > car.s);
    if (car.next < 0) car.next = stopS.length;
    car.y = Infinity;
    const parts = [car.mesh, ...(car.extra ?? [])];
    for (const p of parts) p.position.y = Infinity;
    const [x, z] = track.sample(car.s);
    overhead.update(player.pos.clone().set(x, 12, z));
    sys.place(car, player.pos);
    const t = {
      line: route.short, sign, turn, steps: 0, done: false, axis: 0, step: 0, planar: 0, gap: 0, contact: 0, lost: 0,
      deckGap: 0, continuousStep: 0, jumps: [],
    };
    for (let k = 0; k < 1800; k++) {
      const prev = car.y, before = parts.map(p => p.position.clone());
      overhead.update(car.mesh.position);
      sys.update(0.05);
      t.steps++;
      t.axis = Math.max(t.axis, Math.abs(car.y - prev));
      parts.forEach(({ visible, position: p, rotation }, i) => {
        if (!visible || !overhead.wire.visible) throw Error('Neviditelný vůz nebo drát');
        const step = Math.abs(p.y - before[i].y);
        const planar = Math.hypot(p.x - before[i].x, p.z - before[i].z);
        t.step = Math.max(t.step, step);
        t.planar = Math.max(t.planar, planar);
        // Při 11 m/s je podélný krok nejvýše 0,55 m. Evidovat zvlášť
        // přeskočení na sousední drát, včetně místa a výškového následku.
        if (planar > 1) t.jumps.push({ k, i, x: p.x, z: p.z, planar, step });
        else t.continuousStep = Math.max(t.continuousStep, step);
        const deck = deckAt(p.x, p.z);
        const gap = Math.abs(p.y - (deck ?? terrain.heightAt(p.x, p.z)));
        t.gap = Math.max(t.gap, gap);
        if (deck !== null) t.deckGap = Math.max(t.deckGap, gap);
        const error = contact(p, rotation.y);
        t.contact = Math.max(t.contact, error);
        if (error > 0.01) t.lost++;
      });
      if (car.s >= s + half + car.length) { t.done = true; break; }
    }
    trams.push(t);
  }
  return { lower, trams };
}

async function run(browser, trial, outage) {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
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
  if (trial) await page.evaluate(installTrial);
  if (!outage) {
    const out = 'test-results/stefanik-overhead';
    mkdirSync(out, { recursive: true });
    await page.evaluate(async () => {
      const g = window.game;
      document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
      g.rig.update = () => {
        g.camera.position.set(380, 19, -897);
        g.camera.lookAt(394, 13, -852);
      };
      await g.waitSim(1);
    });
    await page.screenshot({ path: out + '/' + engine + (trial ? '-B' : '-A') + '.jpg', quality: 92 });
  }
  const result = await page.evaluate(measure);
  await page.close();
  console.log(JSON.stringify({ trial, outage, failed, ...result }, (_, v) => typeof v === 'number' ? +v.toFixed(5) : v));
  assert.deepEqual(errors, []);
  if (outage) assert.ok(failed > 0);
  assert.deepEqual(result.trams.map(t => t.line + '/' + t.sign).sort(), ['15/-1', '15/1', '17/-1', '17/1', '6/-1', '6/1']);
  for (const t of result.trams) assert.ok(t.done);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await launchBrowser({ longRun: true });
  console.log(describe(browser));
  try {
    const a = await run(browser, false, false);
    const b = await run(browser, true, false);
    assert.deepEqual(await run(browser, true, true), b);
    for (const r of b.lower) assert.ok(!r.wrong && r.jump < 0.1);
    for (const t of b.trams) {
      assert.ok(t.axis < 0.1 && t.continuousStep < 0.1 && t.deckGap < 0.1 && !t.lost, t.line);
      if (t.turn || process.argv.includes('--prisne')) {
        assert.ok(t.step < 0.1 && t.gap < 0.1, t.line);
      } else {
        // Přímá 17: mimo most přechází mezi souběžnými dráty už v A.
        // Vyžadujeme, aby B nezavedlo žádné nové takové místo ani větší maximum.
        const old = a.trams.find(r => r.line === t.line && r.sign === t.sign);
        assert.ok(t.step <= old.step && t.gap <= old.gap);
        for (const j of t.jumps) assert.ok(old.jumps.some(o => o.k === j.k && o.i === j.i && o.x === j.x && o.z === j.z));
        if (t.step >= 0.1 || t.gap >= 0.1) console.warn('Přímá 17 není připravena k nasazení:', t.sign, t.step, t.gap);
      }
    }
  } finally {
    await browser.close();
  }
}
