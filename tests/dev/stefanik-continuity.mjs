// Bez přepínačů: samotný východní souběh na main. Plný průjezd --pokus
// nebo --prisne jen v oddělené kopii s #624, viz docs/IPR-STEFANIK-VEDENI.md.
// A = profil a vedení #624, B = totéž s výběrem navazující větve.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkRenderer, describe, engine, gameUrl, launchBrowser } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

export async function installContinuity() {
  const { TramWireContinuity } = await import('/src/transit/tramWireContinuity.ts');
  const { stefanikProfile } = await import('/src/world/stefanikProfile.ts');
  const { transitSys: sys, time, terrain } = window.game;
  const { deckAt } = stefanikProfile(terrain);
  const oh = sys.overhead;
  const selector = new TramWireContinuity();
  const stats = window.wireStats = { builds: 0, maxInputs: 0, starts: 0, calls: 0, samples: 0, maxSamples: 0, maxWork: 0 };
  // Zachytit jen přestavby blízkého detailu. Identita úseček se přitom
  // zachovává, s výjimkou vyložených a znovu načtených dlaždic.
  let dirty = true;
  oh.nearby.clear = function () {
    dirty = true;
    Map.prototype.clear.call(this);
  };

  // V produkci je vše přímo v Transit.place. Tady nic neměníme na disku.
  const place = sys.place;
  let car;
  sys.place = function (c, p) {
    car = c;
    try { return place.call(this, c, p); }
    finally { car = undefined; }
  };
  const hits = window.wireHits = new WeakMap();
  const faults = window.wireFaults = [];
  const previous = new WeakMap();
  const trackAxis = oh.trackAxis;
  // výběr větve pod středem vozu se měří zvlášť, vůz usadí produkční kód
  oh.trackAxis = function (part, track0, s0, half, at, heading) {
    measure(at.clone(), at, heading);
    return trackAxis.call(this, part, track0, s0, half, at, heading);
  };
  const measure = (p, node, heading) => {
    if (!oh.group.visible) return;
    if (dirty) {
      if (!selector.rebuild(oh.nearby.values())) throw Error('Překročena mez přestavby vedení');
      stats.builds++;
      stats.maxInputs = Math.max(stats.maxInputs, selector.inputs);
      dirty = false;
    }
    const parts = [car.mesh, ...(car.extra ?? [])];
    const i = parts.findIndex(m => m.position === node);
    const { track, route, variant } = car.line;
    const s = Math.max(0, Math.min(track.length, car.s - i * (car.partLen + car.gap) - car.partLen / 2));
    const hit = selector.align(parts[i], track, s, time.abs, p, heading);
    const { used, samples, exhausted, acquire } = selector.work;
    if (exhausted) throw Error('Vyčerpán rozpočet výběru troleje');
    stats.calls++;
    if (acquire) stats.starts++;
    stats.samples += samples;
    stats.maxSamples = Math.max(stats.maxSamples, samples);
    stats.maxWork = Math.max(stats.maxWork, used);
    hits.set(parts[i], hit);
    if (!hit || sys.cars.length !== 1) return;
    // Nejhorší bod každého souvislého překročení i s konci skutečného drátu.
    const deck = deckAt(p.x, p.z);
    const ground = deck ?? terrain.heightAt(p.x, p.z);
    const gap = Math.abs(p.y - ground);
    if (gap < 0.1) { previous.delete(parts[i]); return; }
    let peak = previous.get(parts[i]);
    if (!peak) {
      peak = { line: route.short, dir: variant.dir, i, gap: 0 };
      previous.set(parts[i], peak);
      faults.push(peak);
    }
    if (gap > peak.gap) Object.assign(peak, { gap, s, x: p.x, y: p.y, z: p.z, deck, ground, ...hit });
  };
}

// Stejný vůz na stejném staničení v souběhu. Jen pro snímek po měření.
export async function fixedView() {
  const g = window.game, sys = g.transitSys;
  const c = (window.shotCars ?? sys.cars).find(c => c.kind === 'tram' && c.line.route.short === '17'
    && Math.sin(c.line.track.sample(c.line.track.project(457, -901).s)[2]) > 0);
  for (const mesh of sys.bodyOf.keys()) mesh.visible = false;
  const { track } = c.line;
  const s = track.project(457, -901).s;
  g.player.spawn(456, -901);
  g.rig.update = () => {
    g.camera.position.set(451, 35, -880);
    g.camera.lookAt(457, 12, -902);
  };
  document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
  sys.update = () => {
    sys.cars.splice(0, sys.cars.length, c);
    c.s = s + c.partLen / 2;
    sys.place(c, g.player.pos);
    sys.syncBodies();
  };
  await g.waitSim(1);
  return c.mesh.position.toArray();
}

// Bez profilu a bez #624: ověřit výběr na skutečných drátech i přes
// hranici dlaždic. Nehodnotíme tu nezměněný most ani povrch pod drátem.
function parallelRun() {
  const { transitSys: sys, player } = window.game;
  const trams = [];
  for (const car of sys.cars) {
    if (car.kind !== 'tram' || car.line.route.short !== '17') continue;
    const { track } = car.line;
    const limits = [track.project(430, -894).s, track.project(540, -926).s];
    const sign = Math.sign(limits[1] - limits[0]);
    if (trams.some(t => t.sign === sign)) continue;
    let prev, planar = 0, step = 0;
    for (let s = Math.min(...limits); s <= Math.max(...limits); s += 0.55) {
      car.s = s + car.partLen / 2;
      const [x, z] = track.sample(s);
      sys.overhead.update(player.pos.clone().set(x, 12, z));
      sys.place(car, player.pos);
      const p = car.mesh.position;
      if (!car.mesh.visible || !window.wireHits.get(car.mesh)) throw Error('Vůz bez kontaktu v ' + [x, z]);
      if (prev) {
        planar = Math.max(planar, Math.hypot(p.x - prev.x, p.z - prev.z));
        step = Math.max(step, Math.abs(p.y - prev.y));
      }
      prev = p.clone();
    }
    trams.push({ sign, planar, step });
  }
  return { trams };
}

async function run(browser, probe, trial, outage) {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  let failed = 0;
  const recovery = outage === 'navrat';
  const unavailable = new Set(), recovered = new Set();
  if (recovery) page.on('response', r => {
    if (r.ok() && unavailable.delete(r.url())) recovered.add(r.url());
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !(outage && /503/.test(m.text()) && m.location().url.includes('/ipr-3d/'))) errors.push(m.text());
  });
  if (outage) await page.route('**/ipr-3d/**', route => {
    if (recovery) {
      const url = route.request().url();
      if (!url.endsWith('.bin') || unavailable.has(url) || recovered.has(url)) return route.continue();
      unavailable.add(url);
    }
    failed++;
    return route.fulfill({ status: 503 });
  });
  await fixClock(page, [2026, 6, 15]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  async function start() {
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
      window.shotCars = [...g.transitSys.cars];
    });
    await page.waitForFunction(() => !window.game.world.missingAround(406, -753).missing, null, { timeout: 120000 });
    if (probe) await page.evaluate(probe.installTrial);
    if (trial) await page.evaluate(installContinuity);
  }
  await start();
  const result = await page.evaluate(probe?.measure ?? parallelRun);
  const { faults, stats } = await page.evaluate(() => ({ faults: window.wireFaults, stats: window.wireStats }));
  console.log(JSON.stringify({ trial, outage, failed, ...result, faults, stats }));
  if (recovery) {
    // Tentýž svět, worker i výběr. Vyložit i samotnou síť a zopakovat
    // všech šest jízd po novém sestavení drátů a návratu výdeje IPR.
    await page.evaluate(() => window.game.player.spawn(3000, 700));
    await page.waitForFunction(() => {
      const { world, transitSys: { overhead } } = window.game;
      return ['0,-2', '1,-2', '0,-1'].every(k => !world.tiles.has(k) && !overhead.tiles.has(k));
    }, null, { timeout: 120000 });
    await page.evaluate(() => window.game.player.spawn(406, -753));
    await page.waitForFunction(() => !window.game.world.missingAround(406, -753).missing, null, { timeout: 120000 });
    // Opakované požadavky ve workeru mají jen budovy, nikoli Hlávkův most.
    const roofs = Object.keys(JSON.parse(readFileSync('src/data/iprBuildingTiles.json', 'utf8')));
    await expect.poll(() => [...recovered].map(url => url.split('/').pop()).sort(), { timeout: 30000 })
      .toEqual(roofs.sort());
    await page.evaluate(() => {
      const cars = window.game.transitSys.cars;
      cars.splice(0, cars.length, ...window.shotCars);
    });
    assert.deepEqual(await page.evaluate(probe.measure), result);
    console.log('Po vyložení a návratu dlaždic shodné jízdy, obnovené soubory budov:', recovered.size);
    // Jednorázové načtení Hlávkova mostu zopakovat až novým startem.
    await start();
    await expect.poll(() => [...unavailable], { timeout: 30000 }).toEqual([]);
    assert.equal(recovered.size, failed);
    assert.deepEqual(await page.evaluate(probe.measure), result);
    console.log('Po novém startu shodné jízdy, celkem obnovených souborů:', recovered.size);
  }
  if (probe && !outage) {
    const out = 'test-results/stefanik-continuity';
    mkdirSync(out, { recursive: true });
    console.log('Poloha na snímku:', await page.evaluate(fixedView));
    await page.screenshot({ path: out + '/' + engine + (trial ? '-B' : '-A') + '.jpg', quality: 92 });
  }
  await page.close();
  assert.deepEqual(errors, []);
  if (outage) assert.ok(failed > 0);
  if (!probe) {
    assert.deepEqual(result.trams.map(t => t.sign).sort(), [-1, 1]);
    return result;
  }
  assert.deepEqual(result.trams.map(t => t.line + '/' + t.sign).sort(), ['15/-1', '15/1', '17/-1', '17/1', '6/-1', '6/1']);
  for (const t of result.trams) assert.ok(t.done);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const strict = process.argv.includes('--prisne');
  const probe = strict || process.argv.includes('--pokus') ? await import('./stefanik-probe.mjs') : null;
  const browser = await launchBrowser({ longRun: true });
  console.log(describe(browser));
  try {
    if (!probe) {
      const { trams } = await run(browser, null, true, false);
      for (const t of trams) assert.ok(t.planar <= 1 && t.step < 0.1);
    } else await compare(browser, probe, strict);
  } finally {
    await browser.close();
  }
}

async function compare(browser, probe, strict) {
  const a = await run(browser, probe, false, false);
  const b = await run(browser, probe, true, false);
  assert.deepEqual(await run(browser, probe, true, true), b);
  if (process.argv.includes('--navrat')) assert.deepEqual(await run(browser, probe, true, 'navrat'), b);
  assert.deepEqual(b.lower, a.lower);
  assert.equal(b.lower.length, 4);
  for (const r of b.lower) assert.ok(!r.wrong && r.jump < 0.1);
  const outside = [];
  for (const t of b.trams) {
    const old = a.trams.find(o => o.line === t.line && o.sign === t.sign);
    assert.equal(t.axis, old.axis);
    assert.equal(t.steps, old.steps);
    assert.ok(t.planar <= 1 && !t.jumps.length && t.step < 0.1 && t.continuousStep < 0.1, t.line);
    assert.ok(t.axis < 0.1 && t.deckGap < 0.1 && t.contact <= 0.01 && !t.lost, t.line);
    if (!t.turn) assert.ok(t.step <= old.step && t.gap <= old.gap);
    if (t.gap >= 0.1) {
      assert.ok(!t.turn);
      outside.push([t.line, t.sign, t.gap]);
    }
  }
  if (outside.length) console.warn('Mimo návrh na DMR – není připraveno:', outside);
  if (strict) assert.deepEqual(outside, []);
}
