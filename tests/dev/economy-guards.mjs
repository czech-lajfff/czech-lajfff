// Ekonomika a Výlet: reprodukce na hranicích transakcí, jízdy a zápisu do localStorage.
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

  const wallet = await page.evaluate(() => {
    const { economy: e } = window.game;
    const before = e.money, len = e.log.length;
    const negative = e.spend(-100, 'test');
    const invalid = e.spend(NaN, 'test', true);
    e.earn(Infinity, 'test');
    const result = { negative, invalid, unchanged: e.money === before && e.log.length === len };
    e.money = before;
    return result;
  });
  check('neplatná transakce nemění peněženku ani deník', () =>
    assert.deepEqual(wallet, { negative: false, invalid: false, unchanged: true }));

  const taxi = await page.evaluate(async () => {
    const g = window.game;
    const { LANDMARKS } = await import('/src/data/landmarks.ts');
    const twin = LANDMARKS.find(l => l.id === 'mm-vez');
    const before = g.economy.money, p = g.player.pos.clone();
    g.taxi.ride(twin);
    g.taxi.ride(twin); // podruhé během stejné prolínačky
    window.dispatchEvent(new Event('pagehide'));
    const snapshot = JSON.parse(localStorage.getItem('prague-life-save'));
    while (g.fading) await new Promise(resolve => setTimeout(resolve, 50));
    g.trip.update(0.5);
    return {
      savedWithoutCharge: snapshot.money === before && Math.hypot(snapshot.pos[0] - p.x, snapshot.pos[1] - p.z) < 1,
      taxiFare: g.economy.log.filter(entry => entry.amount < 0 && entry.label.includes(twin.name)).length,
      moved: g.player.pos.distanceTo(p) > 500, bridge: g.trip.state.done.includes('bridge'),
    };
  });
  check('pagehide před přesunem taxi neuloží jízdné bez cesty; opakovaná volba neúčtuje znova', () => {
    assert.equal(taxi.savedWithoutCharge, true);
    assert.equal(taxi.taxiFare, 1);
    assert.equal(taxi.moved, true);
  });
  check('příjezd taxíkem k věži není přechod mostu', () => assert.equal(taxi.bridge, false));
  const jumped = await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(-505, 158);
    g.trip.update(0.5);
    g.player.spawn(-1034, 21.41);
    g.trip.update(0.5);
    return g.trip.state.done.includes('bridge');
  });
  check('přesun od jedné věže přímo ke druhé není přechod mostu', () => assert.equal(jumped, false));


  const tram = await page.evaluate(() => {
    const g = window.game, sys = g.transitSys;
    const c = sys.cars.find(c => {
      if (c.kind !== 'tram') return false;
      const names = c.line.variant.stops.map(s => s.name);
      return names.indexOf('Malostranské náměstí') >= 0 && names.indexOf('Malostranské náměstí') < names.indexOf('Újezd');
    });
    const from = c.line.variant.stops.findIndex(s => s.name === 'Malostranské náměstí');
    const to = c.line.variant.stops.findIndex(s => s.name === 'Újezd');
    const setStop = i => {
      Object.assign(c, { s: c.line.stopS[i], stoppedAt: i, speed: 0, dwell: 10, next: i + 1 });
      sys.place(c, g.player.pos);
    };
    const m = g.economy.money, initial = g.trip.serialize(), done = () => g.trip.state.done.includes('tram');
    const reset = () => { g.trip.load(initial); g.economy.money = m; };
    setStop(to);
    sys.board(c);
    g.trip.update(0.05);
    sys.exit(c);
    g.trip.update(0.05);
    const sameStop = done();
    reset();

    setStop(from);
    sys.board(c);
    g.trip.update(0.05);
    // Stejný skok po koleji jako přeskočení na další zastávku (Tab).
    setStop(to);
    g.trip.update(0.05);
    sys.exit(c);
    g.trip.update(0.05);
    const skipped = done();
    reset();

    const drive = () => {
      setStop(from);
      sys.board(c);
      while (c.s + 0.5 < c.line.stopS[to]) {
        c.s += 0.5;
        g.trip.update(0.05);
      }
      setStop(to);
      g.trip.update(0.05);
      sys.exit(c);
      g.trip.update(0.05);
    };
    drive();
    drive();
    return { sameStop, skipped, completed: done(), reward: g.economy.money - m };
  });
  check('tramvaj odmění jen souvislou jízdu mezi zastávkami, a to jednou', () =>
    assert.deepEqual(tram, { sameStop: false, skipped: false, completed: true, reward: 100 }));

  const save = await page.evaluate(() => {
    const g = window.game, before = g.economy.money, set = Storage.prototype.setItem;
    let attempts = 0, ok;
    Storage.prototype.setItem = function (...args) {
      if (++attempts > 1) throw new DOMException('druhý zápis selhal', 'QuotaExceededError');
      return set.apply(this, args);
    };
    try { ok = g.save(true); }
    finally { Storage.prototype.setItem = set; }
    const data = JSON.parse(localStorage.getItem('prague-life-save'));
    return { ok, attempts, live: g.economy.money - before, saved: data.money - before, done: data.trip.done.includes('save') };
  });
  check('ruční uložení zapíše krok Výletu i jeho odměnu jedním zápisem', () =>
    assert.deepEqual(save, { ok: true, attempts: 1, live: 50, saved: 50, done: true }));
  check('bez chyb v konzoli', () => assert.deepEqual(errors, []));
} finally { await b.close(); }

if (failures.length) process.exitCode = 1;
