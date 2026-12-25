// Letištní jízdné a placené atrakce: přechody, výpadek okolí a pokračování z uložené polohy.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [], failures = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const check = (name, test) => {
  try { test(); console.log('✓', name); }
  catch (e) { failures.push(name); console.log('✗', name, e.message); }
};

try {
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started);
  // Níže snímky řídí test, aby stejný vzorek šlo přesně zopakovat bez provozu na pozadí.
  await page.evaluate(() => window.game.renderer.setAnimationLoop(null));

  const activities = await page.evaluate(async () => {
    const g = window.game, e = g.economy;
    const { LANDMARKS, PETRIN_TOWER_PRICE } = await import('/src/data/landmarks.ts');
    const { toLocal } = await import('/src/geo/proj.ts');
    const petrin = LANDMARKS.find(l => l.id === 'petrin');
    const race = g.attractions.race, fair = g.attractions.fair;
    const wheel = fair.rides.find(r => r.id === 'wheel');
    const waitFade = async () => { while (g.fading) await new Promise(resolve => setTimeout(resolve, 25)); };
    const savedMoney = () => {
      window.dispatchEvent(new Event('pagehide'));
      return JSON.parse(localStorage.getItem('prague-life-save')).money;
    };
    const results = [];
    const run = async (start, active, end, price) => {
      const before = e.money, len = e.log.length;
      const fade = g.fade;
      // Přerušení před callbackem (např. odchod ze stránky); uložení nesmí obsahovat žádný poplatek.
      g.fade = () => Promise.resolve();
      try { start(); } finally { g.fade = fade; }
      const interrupted = { charge: before - e.money, entries: e.log.length - len, savedCharge: before - savedMoney(), active: active() };
      // Na start už peníze nestačí: kontrola před prolínačkou není rezervace.
      const afterInterrupt = e.money, afterEntries = e.log.length;
      start();
      e.money = 0;
      await waitFade();
      const unaffordable = { money: e.money, entries: e.log.length - afterEntries, active: active() };
      e.money = afterInterrupt;
      if (unaffordable.active) await end();
      const next = e.money, entries = e.log.length;
      start();
      const during = next - savedMoney();
      start(); // opakovaná volba během zatmívání
      await waitFade();
      const completed = { during, charge: next - e.money, entries: e.log.length - entries, active: active() };
      results.push({ interrupted, unaffordable, completed, price });
      await end();
    };

    g.player.spawn(...toLocal(petrin.lat, petrin.lon));
    await run(() => g.places.climb(petrin, PETRIN_TOWER_PRICE), () => g.places.inViewpoint, async () => {
      g.offers = [];
      g.places.updateViewpoint();
      g.offers[0].action();
      await waitFade();
    }, PETRIN_TOWER_PRICE);

    g.player.spawn(race.kiosk.x, race.kiosk.z);
    await run(() => race.start(), () => race.state === 'countdown' && g.vehicles.current === race.playerBoat, () => {
      g.vehicles.tryExit();
      race.update(0);
    }, 200);

    g.time.setDate(2026, 3, 7);
    g.time.seconds = 16 * 3600;
    g.player.spawn(wheel.x + 5, wheel.z);
    fair.site.update(g.player.pos.x, g.player.pos.z, () => true);
    await run(() => fair.startRide(wheel), () => fair.rideActive, async () => {
      fair.updateRide(200);
      await waitFade();
    }, 150);
    return results;
  });
  for (const [i, name] of ['vyhlídka na Petříně', 'závod lodí', 'ruské kolo'].entries()) {
    const { interrupted, unaffordable, completed, price } = activities[i];
    check(`${name}: přerušení před začátkem nic nestrhne ani neuloží`, () =>
      assert.deepEqual(interrupted, { charge: 0, entries: 0, savedCharge: 0, active: false }));
    check(`${name}: zahájení účtuje právě jednou`, () =>
      assert.deepEqual(completed, { during: 0, charge: price, entries: 1, active: true }));
    check(`${name}: při zahájení se znovu kontroluje zůstatek`, () =>
      assert.deepEqual(unaffordable, { money: 0, entries: 0, active: false }));
  }

  const taxi = await page.evaluate(async () => {
    const g = window.game, { LANDMARKS } = await import('/src/data/landmarks.ts');
    const { toLocal } = await import('/src/geo/proj.ts');
    const e = g.economy, p = g.player, lm = LANDMARKS.find(l => l.id === 'mm-vez');
    const [x, z] = toLocal(lm.lat, lm.lon), exit = { x: x + 6, z: z + 6 };
    p.spawn(0, 0, 0);
    e.money = 1500;
    const initial = p.pos.clone(), balance = e.money, entries = e.log.length;
    const initiallyReady = g.world.travelReady(exit.x, exit.z, 80);
    const worldUpdate = g.world.update.bind(g.world), freeSpot = g.collision.freeSpot.bind(g.collision);
    let targetUpdates = 0, readyAtFreeSpot = false, safeSpot = null;
    g.world.update = (fx, fz, budget) => {
      if (Math.hypot(fx - exit.x, fz - exit.z) < 0.01) targetUpdates++;
      return worldUpdate(fx, fz, budget);
    };
    g.collision.freeSpot = (px, pz, radius, maxRadius) => {
      readyAtFreeSpot = g.world.travelReady(px, pz, maxRadius);
      safeSpot = freeSpot(px, pz, radius, maxRadius);
      return safeSpot;
    };
    const waitFade = async () => { while (g.fading) await new Promise(resolve => setTimeout(resolve, 25)); };
    const immediate = () => e.money === balance && e.log.length === entries && p.pos.distanceTo(initial) < 0.1;
    g.taxi.ride(lm);
    const noEarlyCharge = immediate();
    await waitFade();
    const arrived = {
      readyAtFreeSpot, targetUpdates, safe: !!safeSpot && Math.hypot(p.pos.x - safeSpot.x, p.pos.z - safeSpot.z) < 0.1,
      charge: balance - e.money, entries: e.log.length - entries, moved: p.pos.distanceTo(initial) > 500,
    };

    const beforeNoSpot = p.pos.clone(), noSpotBalance = e.money, noSpotEntries = e.log.length;
    g.collision.freeSpot = () => null;
    g.taxi.ride(lm);
    await waitFade();
    const noSafeExit = {
      charge: noSpotBalance - e.money, entries: e.log.length - noSpotEntries,
      moved: p.pos.distanceTo(beforeNoSpot) > 0.1,
    };
    g.collision.freeSpot = freeSpot;
    g.world.update = worldUpdate;
    return { initiallyReady, noEarlyCharge, arrived, noSafeExit };
  });
  check('městské taxi počká na kolize cíle a zaplatí až po bezpečném výstupu', () => {
    assert.equal(taxi.initiallyReady, false);
    assert.equal(taxi.noEarlyCharge, true);
    assert.equal(taxi.arrived.readyAtFreeSpot, true);
    assert.ok(taxi.arrived.targetUpdates > 0);
    assert.ok(taxi.arrived.safe && taxi.arrived.moved && taxi.arrived.charge > 0);
    assert.equal(taxi.arrived.entries, 1);
  });
  check('městské taxi odmítne cestu, když po načtení není volné místo', () =>
    assert.deepEqual(taxi.noSafeExit, { charge: 0, entries: 0, moved: false }));

  const airport = await page.evaluate(async () => {
    const g = window.game, { airport: ap, economy: e, player: p } = g;
    e.money = 1500; // samostatný scénář, nezávislý na výdajích v předchozích kontrolách
    const city = p.pos.clone(), failures = [];
    for (const [mode, file] of [['bus', 'terrain.bin'], ['ae', 'airport.json']]) {
      const before = e.money, len = e.log.length, ticketCount = e.tickets.length;
      const fetch = window.fetch, report = console.error, regionErrors = [];
      // Dva samostatné výpadky na hranici sítě; další volání po chybě musí znovu načíst oblast.
      window.fetch = (...args) => String(args[0]).endsWith(`/region/${file}`)
        ? Promise.resolve(new Response(null, { status: 503 })) : fetch(...args);
      console.error = (msg, ...args) => {
        if (msg === 'okolí Prahy se nenačetlo:') regionErrors.push(String(args[0]));
        else report(msg, ...args);
      };
      try { await ap.travel(mode, 'airport'); }
      finally { window.fetch = fetch; console.error = report; }
      failures.push({
        mode, file, charge: before - e.money, entries: e.log.length - len,
        newTickets: e.tickets.length - ticketCount, moved: p.pos.distanceTo(city) > 0.1, regionErrors,
      });
    }
    const { AIRPORT_ARRIVAL } = await import('/src/airport/travel.ts');
    const { toLocal } = await import('/src/geo/proj.ts');
    const [ax, az] = toLocal(AIRPORT_ARRIVAL.lat, AIRPORT_ARRIVAL.lon);
    const beforeMoveError = e.money, moveErrorEntries = e.log.length, moveErrorTickets = e.tickets.length;
    const source = p.pos.clone(), spawn = p.spawn.bind(p), report = console.error, moveErrors = [];
    p.spawn = (sx, sz, ...args) => {
      if (Math.hypot(sx - ax, sz - az) < 1) throw new Error('injected transfer failure');
      return spawn(sx, sz, ...args);
    };
    console.error = (...args) => {
      if (String(args[0]).includes('injected transfer failure')) moveErrors.push(String(args[0]));
      else report(...args);
    };
    try { await ap.travel('bus', 'airport'); }
    finally { p.spawn = spawn; console.error = report; }
    const moveFailure = {
      charge: beforeMoveError - e.money, entries: e.log.length - moveErrorEntries,
      newTickets: e.tickets.length - moveErrorTickets, moved: p.pos.distanceTo(source) > 0.1,
      usable: g.canTravel && !ap.busy, moveErrors,
    };
    const retryBalance = e.money, retryLen = e.log.length;
    const travel = ap.travel('ae', 'airport');
    await ap.travel('ae', 'airport'); // další volba nesmí spustit druhou cestu
    window.dispatchEvent(new Event('pagehide'));
    const snapshot = JSON.parse(localStorage.getItem('prague-life-save'));
    await travel;
    g.save();
    const restored = g.constructor.loadSave();
    return {
      failures, moveFailure, charge: retryBalance - e.money, entries: e.log.length - retryLen,
      tickets: e.tickets.length,
      savedBefore: snapshot.money === retryBalance && Math.hypot(snapshot.pos[0] - city.x, snapshot.pos[1] - city.z) < 0.1,
      arrived: !!ap.airport && Math.hypot(p.pos.x - ap.airport.arrival.x, p.pos.z - ap.airport.arrival.z) < 0.1,
      pos: [p.pos.x, p.pos.y, p.pos.z], heading: p.heading,
      restored: restored.pos[0] === p.pos.x && restored.pos[1] === p.pos.z && restored.heading === p.heading && restored.height === p.pos.y,
    };
  });
  check('dva neúspěšné přesuny neúčtují jízdné ani nezaloží jízdenku', () =>
    assert.deepEqual(airport.failures, [
      { mode: 'bus', file: 'terrain.bin', charge: 0, entries: 0, newTickets: 0, moved: false, regionErrors: ['Error: terrain.bin: HTTP 503'] },
      { mode: 'ae', file: 'airport.json', charge: 0, entries: 0, newTickets: 0, moved: false, regionErrors: ['Error: airport.json: HTTP 503'] },
    ]));
  check('chyba samotného přesunu nic nestrhne, nezaloží lístek a uvolní cestu', () =>
    assert.deepEqual(airport.moveFailure, {
      charge: 0, entries: 0, newTickets: 0, moved: false, usable: true,
      moveErrors: ['Error: injected transfer failure'],
    }));
  check('expres účtuje 200 Kč až při příjezdu na letiště', () => {
    assert.equal(airport.savedBefore, true);
    assert.equal(airport.arrived, true);
    assert.equal(airport.charge, 200);
    assert.equal(airport.entries, 1);
    assert.equal(airport.tickets, 0);
  });
  check('uložení na letišti zachová polohu, směr i výšku', () => assert.equal(airport.restored, true));

  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started);
  const loaded = await page.evaluate(({ pos, heading }) => {
    const g = window.game, p = g.player.pos;
    return {
      ready: g.airport.region.state === 'ready' && !!g.airport.airport,
      sameSpot: p.distanceTo(new p.constructor(...pos)) < 0.5,
      sameHeading: Math.abs(g.player.heading - heading) < 0.01,
    };
  }, airport);
  check('pokračování ze save začne na letišti na načteném terénu', () =>
    assert.deepEqual(loaded, { ready: true, sameSpot: true, sameHeading: true }));

  const cityReturn = await page.evaluate(async () => {
    const g = window.game, { CITY_STOPS } = await import('/src/airport/travel.ts');
    const { toLocal } = await import('/src/geo/proj.ts');
    const [x, z] = toLocal(CITY_STOPS.bus.lat, CITY_STOPS.bus.lon);
    const p = g.player, e = g.economy, balance = e.money, entries = e.log.length, ticketCount = e.tickets.length;
    const readyInitially = g.world.travelReady(x, z), spawn = p.spawn.bind(p);
    // Odděl jízdné od odměny prvního kroku Výletu, kterou nový lístek jinak legitimně spustí.
    g.trip.load({ done: ['ticket', 'orloj', 'bridge', 'tram', 'funicular', 'petrin', 'treat', 'save'] });
    let readyAtSpawn = false;
    p.spawn = (sx, sz, ...args) => {
      if (Math.hypot(sx - x, sz - z) < 1) readyAtSpawn = g.world.travelReady(x, z);
      return spawn(sx, sz, ...args);
    };
    try { await g.airport.travel('bus', 'city'); }
    finally { p.spawn = spawn; }
    return {
      readyInitially, readyAtSpawn, readyAfter: g.world.travelReady(x, z),
      charge: balance - e.money, entries: e.log.length - entries,
      newTickets: e.tickets.length - ticketCount, ticket: e.tickets.at(-1)?.kind,
      arrived: Math.hypot(p.pos.x - x, p.pos.z - z) < 0.1,
    };
  });
  check('návrat z letiště načte městské kolize dřív, než strhne jízdné a založí jízdenku', () => {
    assert.deepEqual(cityReturn, {
      readyInitially: false, readyAtSpawn: true, readyAfter: true,
      charge: 46, entries: 1, newTickets: 1, ticket: '90', arrived: true,
    });
  });

  check('bez chyb v konzoli', () => assert.deepEqual(errors, []));
} finally { await b.close(); }

if (failures.length) process.exitCode = 1;
