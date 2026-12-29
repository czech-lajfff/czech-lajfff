// Smyčka šesti základních zaměstnání: nástup → průběh → (přerušení uložením) → zrušení → dokončení → výplata → uložení → načtení.
// Taxi, kurýr, řidič tramvaje, IZS (výjezd sanitky), popeláři a závod člunů. Mezizastávky a jízdu zkracuje přemístění,
// čas a výplaty počítá hra; čekání jde přes game.waitSim.
import { startGame } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T, soft } from '../lib/browser.mjs';
import { installEms } from './lib/ems-run.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { courierRun } from './lib/courier-run.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({
    viewport: { width: 480, height: 270 }, locale: 'cs-CZ', reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error('Chyba stránky:', e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push(m.text()); console.error('Chyba konzole:', m.text()); } });
  await fixClock(page, [2026, 6, 15, 11]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', process.env.TEST_QUALITY ?? 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  const ready = async () => {
    await page.waitForFunction(() => !!window.game, null, { timeout: 120000 * T });
    await page.evaluate((soft) => {
      const g = window.game;
      // Smyčka ověřuje logiku; v softwarovém WebGL stačí kreslení vypnout, aby rAF nečekal na obří snímky.
      g.renderer.setSize(160, 120, false);
      if (soft) g.renderer.render = () => { g.renderer.info.render.frame++; };
    }, soft);
    try { await startGame(page, { buttonTimeout: 180000 * T }); }
    catch (e) {
      const state = await page.evaluate(() => ({
        game: !!window.game, started: window.game?.started, frames: window.game?.telemetry?.frames?.stats?.(),
        crash: document.querySelector('#crash')?.textContent?.slice(0, 160) ?? '',
        loading: document.querySelector('#loading-text')?.textContent ?? '',
      })).catch(err => ({ error: err.message }));
      throw new Error(`Hra se nespustila: ${e.message}; stav ${JSON.stringify(state)}`, { cause: e });
    }
    await page.waitForFunction(() => window.game?.started && window.game.roads?.graph && window.game.places?.doors?.length > 10 && !window.game.fading,
      null, { timeout: 180000 * T });
    await page.evaluate((soft) => {
      const g = window.game;
      // Logika smyčky nepotřebuje plné rozlišení; menší kreslicí plátno zrychlí softwarový WebGL.
      g.renderer.setSize(160, 120, false);
      if (soft) g.renderer.render = () => { g.renderer.info.render.frame++; };
      g.time.paused = true;
      g.time.setDate(2026, 6, 15);
      g.time.seconds = 13 * 3600;
      g.city.weather.force('clear', 999, true);
      if (g.roads.traffic) g.roads.traffic.enabled = false;
      g.hud.closeDialog();
      g.offers = [];
    }, soft);
    await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
  };
  await ready();

  const reload = async () => {
    await page.reload();
    await ready();
  };
  const save = async () => page.evaluate(() => {
    const g = window.game;
    if (!g.save()) throw Error('Uložení hry selhalo');
    return JSON.parse(localStorage.getItem('prague-life-save'));
  });

  // ---------- 1. Taxi ----------
  await giveTaxiPermit(page);
  const taxiMid = await page.evaluate(async () => {
    const g = window.game;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    g.player.spawn(0, 0); await g.waitSim(0.1);
    const taxi = g.vehicles.vehicles.filter(v => v.kind === 'taxi' && !v.occupied && !v.queueOnly)
      .sort((a, b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
    if (!taxi) throw Error('Chybí volná taxi');
    g.vehicles.enter(taxi);
    await g.waitSim(0.05);
    g.taxi.rnd = () => 0.1;
    const offer = g.taxi.makeOffer(taxi, { x: taxi.pos.x, z: taxi.pos.z });
    if (!offer) throw Error('Taxi nepřijalo objednávku');
    g.taxi.accept(offer, taxi);
    if (g.missions.current?.kind !== 'taxi') throw Error('Mise taxi nezačala');
    for (let i = 0; i < 300 && !g.taxi.dest; i++) await g.waitSim(0.05);
    if (!g.taxi.dest) throw Error('Cestující nenastoupil do taxi');
    const before = g.economy.money;
    if (!g.save()) throw Error('Uložení taxi selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { before, savedMoney: saved.money, interrupted: saved.jobs?.interrupted, step: g.missions.current.step };
  });
  assert.equal(taxiMid.savedMoney, taxiMid.before);
  assert.equal(taxiMid.interrupted?.kind, 'taxi');
  assert.ok(taxiMid.step >= 1 && taxiMid.step <= 4, `Krok taxi ${taxiMid.step}`);
  await reload();
  const taxiRestored = await page.evaluate(() => {
    const g = window.game;
    return { money: g.economy.money, mission: g.missions.current?.kind ?? null, customer: !!g.taxi.customer,
      point: g.maps.missionPoint?.label ?? null, mode: g.player.mode };
  });
  assert.ok(taxiRestored.point);
  assert.deepEqual(taxiRestored, { money: taxiMid.before, mission: 'taxi', customer: true, point: taxiRestored.point, mode: 'vehicle' });
  await page.evaluate(() => { const g = window.game; g.vehicles.current.speed = 0; g.vehicles.tryExit(); });

  const taxiCancel = await page.evaluate(async () => {
    const g = window.game;
    g.player.spawn(0, 0); await g.waitSim(0.1);
    const taxi = g.vehicles.vehicles.filter(v => v.kind === 'taxi' && !v.occupied && !v.queueOnly)
      .sort((a, b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
    g.vehicles.enter(taxi); await g.waitSim(0.05);
    g.taxi.rnd = () => 0.1;
    const offer = g.taxi.makeOffer(taxi, { x: taxi.pos.x, z: taxi.pos.z });
    g.taxi.accept(offer, taxi);
    const before = g.economy.money;
    g.vehicles.tryExit();
    await g.waitSim(0.1);
    return { before, after: g.economy.money, mission: g.missions.current?.kind ?? null,
      customer: !!g.taxi.customer, active: g.taxi.active, point: g.maps.missionPoint?.label ?? null, mode: g.player.mode };
  });
  assert.deepEqual(taxiCancel, { before: taxiMid.before, after: taxiMid.before, mission: null, customer: false, active: false, point: null, mode: 'foot' });

  const taxiDone = await page.evaluate(async () => {
    const g = window.game;
    g.player.spawn(0, 0); await g.waitSim(0.1);
    const taxi = g.vehicles.vehicles.filter(v => v.kind === 'taxi' && !v.occupied && !v.queueOnly)
      .sort((a, b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
    g.vehicles.enter(taxi); await g.waitSim(0.05);
    g.taxi.rnd = () => 0.1;
    const offer = g.taxi.makeOffer(taxi, { x: taxi.pos.x, z: taxi.pos.z });
    g.taxi.accept(offer, taxi);
    for (let i = 0; i < 300 && !g.taxi.dest; i++) await g.waitSim(0.05);
    if (!g.taxi.dest) throw Error('Cestující nenastoupil do taxi');
    const before = g.economy.money, statsBefore = { ...g.missions.taxiStats }, ratingBefore = g.missions.ratings.taxi?.completed ?? 0;
    for (let i = 0; i < 600 && g.missions.current?.kind === 'taxi'; i++) {
      const d = g.taxi.dest, v = g.vehicles.current;
      if (d && v) {
        const y = g.collision.groundAt(d.x, d.z, v.pos.y).y;
        v.pos.set(d.x, y, d.z);
        v.speed = 0;
      }
      await g.waitSim(0.05);
    }
    if (g.missions.current) throw Error('Jízda taxi neskončila');
    const after = g.economy.money, statsAfter = g.missions.taxiStats;
    const out = { delta: after - before, earnedDelta: statsAfter.earned - statsBefore.earned,
      completedDelta: statsAfter.completed - statsBefore.completed,
      ratingDelta: (g.missions.ratings.taxi?.completed ?? 0) - ratingBefore,
      rides: g.taxi.duty.shift?.rides, logAmount: g.economy.log[0]?.amount ?? 0 };
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    await g.waitSim(0.05);
    if (!g.save()) throw Error('Uložení taxi po jízdě selhalo');
    return { ...out, before, money: after, savedMoney: JSON.parse(localStorage.getItem('prague-life-save')).money };
  });
  assert.ok(taxiDone.delta >= 0 && taxiDone.rides === 1, 'Jízda se nezapsala do směny'); // jízdné patří firmě, řidiči zůstane spropitné
  assert.equal(taxiDone.earnedDelta, taxiDone.delta);
  assert.equal(taxiDone.completedDelta, 1);
  assert.equal(taxiDone.ratingDelta, 1);
  if (taxiDone.delta) assert.equal(taxiDone.logAmount, taxiDone.delta);
  assert.equal(taxiDone.savedMoney, taxiDone.money);
  let lastMoney = taxiDone.money;
  console.log('✓ taxi: uložení uprostřed, zrušení, dokončení a výplata', taxiDone.delta);

  // ---------- 2. Kurýr ----------
  const courierMid = await page.evaluate(async () => {
    const g = window.game, c = g.roads.courier;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    g.player.spawn(0, 0); await g.waitSim(0.1);
    c.makeOffers();
    if (!c.offers.length) throw Error('Kurýr nemá nabídku');
    c.accept(c.offers[0]);
    if (g.missions.current?.kind !== 'courier') throw Error('Kurýr nezačal');
    g.missions.update(c.prepLeft + 0.02);
    const before = g.economy.money, deliveriesBefore = c.stats.deliveries;
    if (!g.save()) throw Error('Uložení kurýra selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { before, savedMoney: saved.money, interrupted: saved.jobs?.interrupted, run: saved.jobs?.courierRun?.stops.length ?? 0, deliveriesBefore };
  });
  assert.equal(courierMid.savedMoney, courierMid.before);
  // rozvoz se po načtení obnoví, neruší se jako jízda taxi
  assert.equal(courierMid.interrupted, null);
  assert.ok(courierMid.run > 0, 'Rozvoz se neuložil');
  await reload();
  const courierResumed = await page.evaluate(() => {
    const g = window.game, c = g.roads.courier;
    return { money: g.economy.money, mission: g.missions.current?.kind ?? null, stops: c.order ? 1 + c.pending.length : 0,
      deliveries: c.stats.deliveries, point: !!g.maps.missionPoint };
  });
  assert.deepEqual(courierResumed, { money: courierMid.before, mission: 'courier', stops: courierMid.run,
    deliveries: courierMid.deliveriesBefore, point: true });

  const courierCancel = await page.evaluate(async () => {
    const g = window.game, c = g.roads.courier;
    const before = g.economy.money, deliveriesBefore = c.stats.deliveries, earnedBefore = c.stats.earned;
    c.cancel();
    await g.waitSim(0.1);
    return { before, after: g.economy.money, mission: g.missions.current?.kind ?? null, order: !!c.order,
      pending: c.pending.length, deliveries: c.stats.deliveries - deliveriesBefore, earned: c.stats.earned - earnedBefore,
      point: g.maps.missionPoint?.label ?? null };
  });
  assert.deepEqual(courierCancel, { before: courierMid.before, after: courierMid.before, mission: null, order: false,
    pending: 0, deliveries: 0, earned: 0, point: null });

  const courierFee = await page.evaluate(() => window.game.vehicles.vehicles.find(v => v.kind === 'ebike')?.spec.fee ?? 0);
  const courierOutcome = await page.evaluate(courierRun);
  assert.ok(courierOutcome.reward > 0 && courierOutcome.reward === courierOutcome.expected);
  assert.equal(courierOutcome.active, false);
  assert.equal(courierOutcome.goal, null);
  const courierDone = await page.evaluate(() => {
    const g = window.game;
    const money = g.economy.money;
    if (!g.save()) throw Error('Uložení kurýra po doručení selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { money, savedMoney: saved.money, interrupted: saved.jobs?.interrupted,
      deliveries: saved.jobs?.stats?.courier?.deliveries ?? 0,
      rating: g.missions.ratings.courier?.completed ?? 0 };
  });
  assert.equal(courierDone.money, courierMid.before - courierFee + courierOutcome.reward);
  assert.equal(courierDone.savedMoney, courierDone.money);
  assert.equal(courierDone.interrupted, null);
  assert.equal(courierDone.deliveries, courierOutcome.count);
  assert.equal(courierDone.rating, courierOutcome.count);
  lastMoney = courierDone.money;
  console.log('✓ kurýr: uložení uprostřed, zrušení, dokončení a výplata', courierOutcome.reward, 'po odečtu kola', courierFee);

  // ---------- 3. Řidič tramvaje ----------
  const tramMid = await page.evaluate(async () => {
    const g = window.game, d = g.tramDriver;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    g.player.spawn(0, 0); await g.waitSim(0.1);
    const line = d.lines().sort((a, b) => a.variant.stops.length - b.variant.stops.length)[0];
    if (!line) throw Error('Chybí tramvajová linka');
    const stops = line.variant.stops.length;
    const before = g.economy.money;
    d.start(line, 0);
    for (let i = 0; i < 300 && !(d.active && !g.fading); i++) await g.waitSim(0.05);
    if (!d.active || !d.shift) throw Error('Směna tramvaje nezačala');
    const sh = d.shift;
    d.openDoors(sh); d.closeDoors(sh);
    if (d.shift?.next !== 1) throw Error('První zastávka tramvaje neproběhla');
    if (!g.save()) throw Error('Uložení tramvaje selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { before, savedMoney: saved.money, stops, next: sh.next };
  });
  assert.equal(tramMid.savedMoney, tramMid.before);
  await reload();
  const tramCleared = await page.evaluate(() => {
    const g = window.game;
    return { money: g.economy.money, active: g.tramDriver.active, mission: g.missions.current?.kind ?? null,
      mode: g.player.mode, rating: g.missions.ratings.tram?.completed ?? 0, ghost: !!g.transitSys.ghost };
  });
  assert.deepEqual(tramCleared, { money: tramMid.before, active: false, mission: null, mode: 'foot', rating: 0, ghost: false });

  const tramCancel = await page.evaluate(async () => {
    const g = window.game, d = g.tramDriver;
    g.player.spawn(0, 0); await g.waitSim(0.1);
    const line = d.lines().sort((a, b) => a.variant.stops.length - b.variant.stops.length)[0];
    const before = g.economy.money, ratingBefore = g.missions.ratings.tram?.completed ?? 0;
    d.start(line, 0);
    for (let i = 0; i < 300 && !(d.active && !g.fading); i++) await g.waitSim(0.05);
    if (!d.active || !d.shift) throw Error('Směna tramvaje pro zrušení nezačala');
    d.end('test');
    g.hud.closeDialog();
    await g.waitSim(0.1);
    return { before, after: g.economy.money, active: d.active, lastPay: d.last?.pay ?? null,
      mission: g.missions.current?.kind ?? null, mode: g.player.mode,
      rating: (g.missions.ratings.tram?.completed ?? 0) - ratingBefore };
  });
  assert.deepEqual(tramCancel, { before: tramMid.before, after: tramMid.before, active: false, lastPay: 0,
    mission: null, mode: 'foot', rating: 0 });

  const tramDone = await page.evaluate(async () => {
    const g = window.game, d = g.tramDriver;
    g.player.spawn(0, 0); await g.waitSim(0.1);
    const line = d.lines().sort((a, b) => a.variant.stops.length - b.variant.stops.length)[0];
    const stops = line.variant.stops.length;
    const before = g.economy.money, ratingBefore = g.missions.ratings.tram?.completed ?? 0;
    d.start(line, 0);
    for (let i = 0; i < 300 && !(d.active && !g.fading); i++) await g.waitSim(0.05);
    if (!d.active || !d.shift) throw Error('Směna tramvaje nezačala');
    for (let guard = 0; d.active && guard < 1000; guard++) {
      const sh = d.shift;
      sh.s = sh.line.stopS[sh.next];
      sh.speed = 0;
      d.openDoors(sh);
      d.closeDoors(sh);
    }
    if (d.active) throw Error('Směna tramvaje neskončila');
    const after = g.economy.money, last = d.last;
    g.hud.closeDialog();
    await g.waitSim(0.05);
    if (!g.save()) throw Error('Uložení tramvaje po směně selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { delta: after - before, pay: last?.pay ?? 0, served: last?.served ?? 0, stops,
      ratingDelta: (g.missions.ratings.tram?.completed ?? 0) - ratingBefore,
      savedMoney: saved.money, interrupted: saved.jobs?.interrupted };
  });
  assert.ok(tramDone.pay > 0 && tramDone.served === tramDone.stops, `Tramvaj ${JSON.stringify(tramDone)}`);
  assert.equal(tramDone.delta, tramDone.pay);
  assert.equal(tramDone.ratingDelta, 1);
  assert.equal(tramDone.savedMoney, tramMid.before + tramDone.pay);
  assert.equal(tramDone.interrupted, null);
  lastMoney = tramDone.savedMoney;
  console.log('✓ tramvaj: uložení uprostřed, zrušení, dokončení a výplata', tramDone.pay);

  // ---------- 4. IZS: výjezd záchranky ----------
  await installEms(page);
  const izsMid = await page.evaluate(async () => {
    const g = window.game;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    g.player.spawn(0, 0); await g.waitSim(0.1);
    await window.ems.accept(await window.ems.find(true));
    await window.ems.until('transport');
    const before = g.economy.money;
    if (!g.save()) throw Error('Uložení sanitky selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { before, savedMoney: saved.money, interrupted: saved.jobs?.interrupted, step: g.missions.current.step };
  });
  assert.equal(izsMid.savedMoney, izsMid.before);
  assert.equal(izsMid.interrupted?.kind, 'ambulance');
  assert.equal(izsMid.interrupted?.step, izsMid.step, 'Krok převozu sanitky se ztratil z uložení');
  await reload();
  const izsCleared = await page.evaluate(() => {
    const g = window.game;
    return { money: g.economy.money, mission: g.missions.current?.kind ?? null,
      point: g.maps.missionPoint?.label ?? null, rating: g.missions.ratings.ambulance?.completed ?? 0,
      mode: g.player.mode, scene: !!g.ambulance.scene };
  });
  assert.deepEqual(izsCleared, { money: izsMid.before, mission: null, point: null, rating: 0, mode: 'foot', scene: false });

  await installEms(page);
  const izsCancel = await page.evaluate(async () => {
    const g = window.game;
    g.player.spawn(0, 0); await g.waitSim(0.1);
    await window.ems.accept(await window.ems.find(true));
    const before = g.economy.money, ratingBefore = g.missions.ratings.ambulance?.completed ?? 0;
    g.vehicles.tryExit();
    await g.waitSim(0.15);
    return { before, after: g.economy.money, mission: g.missions.current?.kind ?? null,
      point: g.maps.missionPoint?.label ?? null, rating: (g.missions.ratings.ambulance?.completed ?? 0) - ratingBefore,
      mode: g.player.mode };
  });
  assert.deepEqual(izsCancel, { before: izsMid.before, after: izsMid.before, mission: null,
    point: null, rating: 0, mode: 'foot' });

  const izsDone = await page.evaluate(async () => {
    const g = window.game;
    const { ambulanceWage } = await import('/src/missions/emsDispatch.ts');
    g.player.spawn(0, 0); await g.waitSim(0.1);
    await window.ems.accept(await window.ems.find(true));
    const v = window.ems.vehicle;
    const before = g.economy.money, ratingBefore = g.missions.ratings.ambulance?.completed ?? 0;
    await window.ems.until('transport');
    const riding = g.missions.current.step;
    // Až 10 minut práce za volantem před dojezdem k nemocnici a pauza uprostřed.
    const { limit, clock } = g.missions.current;
    g.missions.update(Math.min(600, limit - clock - 120));
    if (g.missions.current?.step !== riding) throw Error('Práce před převozem nesměla skončit: ' + g.missions.current?.step);
    const pauseBefore = { clock: g.missions.current.clock, sim: g.simTime, money: g.economy.money };
    g.setPaused(true);
    await new Promise(r => setTimeout(r, 150));
    const pauseDuring = { clock: g.missions.current?.clock ?? -1, sim: g.simTime, money: g.economy.money, paused: g.paused };
    g.setPaused(false);
    if (!pauseDuring.paused || pauseDuring.clock !== pauseBefore.clock || pauseDuring.sim !== pauseBefore.sim || pauseDuring.money !== pauseBefore.money)
      throw Error('Pauza změnila čas nebo mzdu: ' + JSON.stringify({ pauseBefore, pauseDuring }));
    // Škoda 117 Kč (stejně jako mzda za 15 minut) nesmí strhnout odpracovanou mzdu.
    g.vehicles.impact(v, 117, 0);
    await window.ems.until('handover');
    const goal = g.missions.current;
    g.player.spawn(goal.objectives[goal.step].at.x + 1.6, goal.objectives[goal.step].at.z);
    await g.waitSim(0.1);
    g.input.setVirtual('KeyE', 1);
    const worked = g.missions.current.worked + goal.objectives[goal.step].seconds + 0.05;
    try { g.missions.update(goal.objectives[goal.step].seconds + 0.05); } finally { g.input.setVirtual('KeyE', 0); }
    if (g.missions.current) throw Error('Předání sanitky neskončilo: ' + g.missions.current?.step);
    const after = g.economy.money, expectedWage = ambulanceWage(worked), rating = g.missions.ratings.ambulance;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    await g.waitSim(0.05);
    if (!g.save()) throw Error('Uložení sanitky po výjezdu selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { delta: after - before, expectedWage, worked,
      ratingDelta: (rating?.completed ?? 0) - ratingBefore, ratingPay: (rating?.pay ?? 0),
      ratingStars: rating?.stars ?? 0,
      logAmount: g.economy.log[0]?.amount ?? 0,
      savedMoney: saved.money, interrupted: saved.jobs?.interrupted,
      savedRating: saved.jobs?.ratings?.ambulance?.completed ?? 0,
      savedPay: saved.jobs?.ratings?.ambulance?.pay ?? 0 };
  });
  assert.ok(izsDone.worked > 0);
  assert.ok(izsDone.expectedWage > 0);
  assert.equal(izsDone.expectedWage, Math.round(466 * izsDone.worked / 3600));
  assert.equal(izsDone.delta, izsDone.expectedWage);
  assert.equal(izsDone.logAmount, izsDone.expectedWage);
  assert.equal(izsDone.ratingDelta, 1);
  assert.ok(izsDone.ratingStars < 5, 'Škoda musí snížit hodnocení záchranky');
  assert.equal(izsDone.ratingPay, izsDone.expectedWage);
  assert.equal(izsDone.savedMoney, izsMid.before + izsDone.expectedWage);
  assert.equal(izsDone.interrupted, null);
  assert.equal(izsDone.savedRating, 1);
  assert.equal(izsDone.savedPay, izsDone.expectedWage);
  lastMoney = izsDone.savedMoney;
  console.log('✓ IZS (sanitka): uložení kroku převozu, zrušení, dokončení a mzda', izsDone.expectedWage);

  // ---------- 5. Popeláři ----------
  const wasteStop = `
    const act = () => { g.offers.length = 0; job.update(0.02); const o = g.offers.find(o => o.key === 'KeyE'); if (!o) throw Error('Chybí interakce svozu v ' + s.phase); o.action(); };
    const one = (at) => {
      g.vehicles.enter(v);
      v.pos.set(at.drive.x, g.collision.groundAt(at.drive.x, at.drive.z, -Infinity).y, at.drive.z);
      v.speed = 1; job.update(0.02);
      if (s.phase !== 'drive') throw Error('Svoz za jízdy: ' + s.phase);
      v.speed = 0; job.update(0.02);
      g.vehicles.tryExit();
      g.player.spawn(at.x, at.z); act();
      g.player.spawn(v.pos.x - 3.5 * Math.sin(v.heading), v.pos.z - 3.5 * Math.cos(v.heading)); act();
      if (s.phase !== 'tip') throw Error('Zavěšení nádoby: ' + s.phase);
      g.input.setVirtual('KeyE', 1);
      try { job.update(10); } finally { g.input.setVirtual('KeyE', 0); }
      if (s.phase !== 'return') throw Error('Vysypání nádoby: ' + s.phase);
      g.player.spawn(at.x, at.z); act();
    };`;
  const wasteMid = await page.evaluate(async (helper) => {
    const g = window.game, job = g.waste;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    g.player.spawn(-174.3, -10.1); await g.waitSim(0.1);
    job.district = 'oldTown';
    if (!job.start(false)) throw Error('Svoz nezačal');
    const s = job.shift, v = s.truck, before = g.economy.money;
    const stop = new Function('g', 'job', 's', 'v', helper + '\nreturn one;')(g, job, s, v);
    stop(s.route[0]);
    if (s.index !== 1) throw Error('První stanoviště svozu: ' + s.index);
    if (!g.save()) throw Error('Uložení svozu selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { before, savedMoney: saved.money, routeLength: s.route.length, index: s.index };
  }, wasteStop);
  assert.equal(wasteMid.savedMoney, wasteMid.before);
  assert.ok(wasteMid.routeLength >= 2);
  await reload();
  const wasteCleared = await page.evaluate(() => {
    const g = window.game;
    return { money: g.economy.money, shift: !!g.waste.shift, rating: g.missions.ratings.waste?.completed ?? 0,
      truck: g.vehicles.vehicles.some(v => v.carSpec?.body === 'wasteTruck'), mode: g.player.mode };
  });
  assert.deepEqual(wasteCleared, { money: wasteMid.before, shift: false, rating: 0, truck: false, mode: 'foot' });

  const wasteCancel = await page.evaluate(async () => {
    const g = window.game, job = g.waste;
    g.player.spawn(-174.3, -10.1); await g.waitSim(0.1);
    job.district = 'oldTown';
    if (!job.start(false)) throw Error('Svoz pro zrušení nezačal');
    const truck = job.shift.truck, before = g.economy.money, ratingBefore = g.missions.ratings.waste?.completed ?? 0;
    job.act('ap:waste:end');
    await g.waitSim(0.1);
    return { before, after: g.economy.money, shift: !!job.shift, truckInScene: !!truck.model.root.parent,
      inFleet: g.vehicles.vehicles.includes(truck), rating: (g.missions.ratings.waste?.completed ?? 0) - ratingBefore,
      waypoint: g.maps.waypoint?.label ?? null };
  });
  assert.deepEqual(wasteCancel, { before: wasteMid.before, after: wasteMid.before, shift: false, truckInScene: false,
    inFleet: false, rating: 0, waypoint: null });

  const wasteDone = await page.evaluate(async (helper) => {
    const g = window.game, job = g.waste;
    g.player.spawn(-174.3, -10.1); await g.waitSim(0.1);
    job.district = 'oldTown';
    if (!job.start(false)) throw Error('Svoz k dokončení nezačal');
    const s = job.shift, v = s.truck, before = g.economy.money, ratingBefore = g.missions.ratings.waste?.completed ?? 0;
    const stop = new Function('g', 'job', 's', 'v', helper + '\nreturn one;')(g, job, s, v);
    const count = s.route.length;
    for (let i = 0; i < count && job.shift; i++) stop(s.route[s.index]);
    if (job.shift) throw Error('Svoz neskončil v ' + s.index);
    const after = g.economy.money;
    g.hud.closeDialog();
    await g.waitSim(0.05);
    if (!g.save()) throw Error('Uložení svozu po směně selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { delta: after - before, expected: 45 * count, count,
      ratingDelta: (g.missions.ratings.waste?.completed ?? 0) - ratingBefore,
      savedMoney: saved.money, savedRating: saved.jobs?.ratings?.waste?.completed ?? 0,
      truck: g.vehicles.vehicles.some(v => v.carSpec?.body === 'wasteTruck') };
  }, wasteStop);
  assert.equal(wasteDone.delta, wasteDone.expected);
  assert.equal(wasteDone.ratingDelta, 1);
  assert.equal(wasteDone.savedMoney, wasteMid.before + wasteDone.delta);
  assert.equal(wasteDone.savedRating, 1);
  assert.equal(wasteDone.truck, false);
  lastMoney = wasteDone.savedMoney;
  console.log('✓ popeláři: uložení uprostřed, zrušení, dokončení a výplata', wasteDone.delta);

  // ---------- 6. Závod člunů ----------
  const startRace = `
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    g.player.spawn(r.kiosk.x, r.kiosk.z);
    await g.waitSim(0.15);
    if (r.state !== 'idle') throw Error('Závod nezačíná v klidu: ' + r.state);
    const before = g.economy.money;
    if (!r.start()) throw Error('Závod nešlo spustit');
    for (let i = 0; i < 200 && r.state === 'idle'; i++) await g.waitSim(0.05);
    for (let i = 0; i < 200 && r.state === 'countdown'; i++) await g.waitSim(0.05);
    if (r.state !== 'racing') throw Error('Závod nezačal: ' + r.state);`;
  const raceMid = await page.evaluate(async (helper) => {
    const g = window.game, r = g.attractions.race;
    await (new Function('g', 'r', 'return (async () => {' + helper + '})()'))(g, r);
    const c = r.course[r.checkpoint], v = g.vehicles.current;
    if (!v) throw Error('Chybí člun závodu');
    v.pos.x = c.x; v.pos.z = c.z; v.speed = 0;
    await g.waitSim(0.15);
    if (r.checkpoint < 1) throw Error('Bójka se nepočítala');
    if (!g.save()) throw Error('Uložení závodu selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { savedMoney: saved.money, money: g.economy.money, state: r.state, checkpoint: r.checkpoint };
  }, startRace);
  assert.equal(raceMid.money, raceMid.savedMoney);
  assert.equal(raceMid.state, 'racing');
  await reload();
  const raceCleared = await page.evaluate(() => {
    const g = window.game, r = g.attractions.race;
    return { money: g.economy.money, state: r.state, boat: !!r.playerBoat,
      mission: g.missions.current?.kind ?? null, rating: g.missions.ratings.race?.completed ?? 0,
      point: g.maps.waypoint?.label ?? null, mode: g.player.mode };
  });
  assert.deepEqual(raceCleared, { money: raceMid.money, state: 'idle', boat: false, mission: null, rating: 0, point: null, mode: 'foot' });

  const raceCancel = await page.evaluate(async (helper) => {
    const g = window.game, r = g.attractions.race;
    const out = await (new Function('g', 'r', 'return (async () => {' + helper + `
      const beforeExit = g.economy.money;
      g.vehicles.current.speed = 0;
      g.vehicles.tryExit();
      r.update(0);
      await g.waitSim(0.1);
      for (let i = 0; i < 50 && r.state !== 'idle'; i++) await g.waitSim(0.05);
      return { before, beforeExit, after: g.economy.money, state: r.state, boat: !!r.playerBoat,
        rating: g.missions.ratings.race?.completed ?? 0, point: g.maps.waypoint?.label ?? null };
    })()`))(g, r);
    return out;
  }, startRace);
  assert.equal(raceCancel.after, raceCancel.before - 200);
  assert.equal(raceCancel.beforeExit, raceCancel.after);
  assert.equal(raceCancel.state, 'idle');
  assert.equal(raceCancel.boat, false);
  assert.equal(raceCancel.rating, 0);
  assert.equal(raceCancel.point, null);

  const raceDone = await page.evaluate(async (helper) => {
    const g = window.game, r = g.attractions.race;
    const before = await (new Function('g', 'r', 'return (async () => {' + helper + `
      return before;
    })()`))(g, r);
    let guard = 0;
    while (r.state === 'racing' && guard++ < 200) {
      const cp = r.course[r.checkpoint], v = g.vehicles.current;
      if (!v) throw Error('Chybí člun závodu');
      v.pos.x = cp.x; v.pos.z = cp.z; v.speed = 0;
      await g.waitSim(0.12);
    }
    if (r.state !== 'finished') throw Error('Závod neskončil: ' + r.state);
    const after = g.economy.money, rating = g.missions.ratings.race, best = r.best;
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    for (let i = 0; i < 60 && r.state !== 'idle'; i++) await g.waitSim(0.05);
    if (r.state !== 'idle') { r.update(0); await g.waitSim(0.05); }
    g.player.spawn(r.kiosk.x, r.kiosk.z);
    await g.waitSim(0.1);
    if (g.player.mode !== 'foot') throw Error('Po závodě není hráč pěšky: ' + g.player.mode);
    if (!g.save()) throw Error('Uložení závodu po dokončení selhalo');
    const saved = JSON.parse(localStorage.getItem('prague-life-save'));
    return { before, after, prize: rating?.pay ?? 0, ratingDelta: rating?.completed ?? 0, best,
      state: r.state, savedMoney: saved.money, savedBest: saved.attractions?.raceBest ?? null,
      savedRating: saved.jobs?.ratings?.race?.completed ?? 0 };
  }, startRace);
  assert.ok(raceDone.prize > 0);
  assert.equal(raceDone.after - raceDone.before, raceDone.prize - 200);
  assert.equal(raceDone.ratingDelta, 1);
  assert.ok(raceDone.best !== null);
  assert.equal(raceDone.state, 'idle');
  assert.equal(raceDone.savedMoney, raceDone.after);
  assert.equal(raceDone.savedBest, raceDone.best);
  assert.equal(raceDone.savedRating, 1);
  lastMoney = raceDone.after;
  console.log('✓ závod člunů: uložení uprostřed, zrušení, dokončení a čistá výhra', raceDone.prize - 200);

  // ---------- Uložení po všech šesti a jedno společné načtení ----------
  const finalSave = await save();
  assert.equal(finalSave.money, lastMoney);
  const snapshot = await page.evaluate(() => {
    const g = window.game;
    const ratings = Object.fromEntries(['taxi', 'courier', 'tram', 'ambulance', 'waste', 'race']
      .map(k => [k, g.missions.ratings[k]?.completed ?? 0]));
    return { money: g.economy.money, ratings,
      taxi: { ...g.missions.taxiStats }, courier: { ...g.roads.courier.stats }, raceBest: g.attractions.race.best };
  });
  for (const [kind, count] of Object.entries(snapshot.ratings)) assert.ok(count > 0, `Chybí hodnocení ${kind}`);
  await reload();
  const afterReload = await page.evaluate(() => {
    const g = window.game;
    const ratings = Object.fromEntries(['taxi', 'courier', 'tram', 'ambulance', 'waste', 'race']
      .map(k => [k, g.missions.ratings[k]?.completed ?? 0]));
    return { money: g.economy.money, ratings,
      taxi: { ...g.missions.taxiStats }, courier: { ...g.roads.courier.stats }, raceBest: g.attractions.race.best,
      active: { mission: g.missions.current?.kind ?? null, taxiCustomer: !!g.taxi.customer,
        courierOrder: !!g.roads.courier.order, courierPending: g.roads.courier.pending.length,
        tram: g.tramDriver.active, ambulanceScene: !!g.ambulance.scene, waste: !!g.waste.shift,
        race: g.attractions.race.state, mode: g.player.mode } };
  });
  assert.deepEqual({ ...afterReload, active: undefined }, { ...snapshot, active: undefined });
  assert.deepEqual(afterReload.active, { mission: null, taxiCustomer: false, courierOrder: false, courierPending: 0,
    tram: false, ambulanceScene: false, waste: false, race: 'idle', mode: 'foot' });

  assert.deepEqual(errors, []);
  console.log('Smyčka 6 zaměstnání: taxi, kurýr, tramvaj, IZS, popeláři i závod člunů přežily uložení, zrušení i načtení; každá odměna jen jednou.');
} finally {
  await browser.close();
}
