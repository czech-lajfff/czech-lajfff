// Noční závody (#1144): sraz jen v noci, rozhovor, start, jízda se skutečným provozem, výsledek v telefonu, uložení a zásah
// policie. Auto hráče vede skript po trati (jízdu samu ověřuje fyzika), soupeři jedou sami. Měří draw cally na srazu.
// Snímky do test-results/night-race/. Použití: node tests/dev/night-race.mjs [--quality=medium] [--site=4] [--view=1280x720] [--only=sraz]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const quality = arg('quality', 'medium'), siteIndex = Number(arg('site', 4)), out = 'test-results/night-race';
const [width, height] = arg('view', '1280x720').split('x').map(Number), only = arg('only', ''); // --only=sraz: jen snímky srazu
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 5, 15, 21]); // 23 h letního času
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  // softwarové WebGL kreslí kolem 1 snímku/s: při čekání se jen počítá simulace, kreslí se pro snímky a měření
  const draw = (on) => page.evaluate((v) => new Promise((done) => {
    const r = window.game.renderer;
    window.drawScene ??= r.render;
    r.render = v ? window.drawScene : () => {};
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)));
  }), on);
  const wait = (fn, a, timeout = 120000) => page.waitForFunction(fn, a, { timeout, polling: 250 }).catch(async (e) => {
    const state = await page.evaluate(() => {
      const g = window.game, d = g.races.scene?.debug, r = d?.run, c = window.raceCar;
      return { sim: g.simTime, book: g.races.book, deal: !!d?.deal, st: r?.st, settled: r?.settled, car: c && { x: c.pos.x, z: c.pos.z, v: c.speed, current: g.vehicles.current === c }, player: { ...g.player.pos } };
    }).catch((q) => q.message);
    console.log('stav při selhání', JSON.stringify(state), 'chyby', errors);
    await page.screenshot({ path: `${out}/${quality}-selhani.jpg`, quality: 85, type: 'jpeg' });
    throw e;
  });
  const shot = async (name) => {
    await draw(true);
    await page.screenshot({ path: `${out}/${quality}-${name}.jpg`, quality: 85, type: 'jpeg' });
    await draw(false);
  };

  // ve dne se nic nekoná ani nabízí
  const day = await page.evaluate(async () => {
    const { meetsNow } = await import('/src/racing/raceMeet.ts');
    return meetsNow({ day: window.game.time.day, wd: 6, hours: 14, wet: 0, snow: 0 }).length;
  });
  assert.equal(day, 0, 've dne se sraz nekoná');

  const site = await page.evaluate(async (i) => {
    const g = window.game, { MEET_SITES } = await import('/src/racing/raceMeet.ts'), s = MEET_SITES[i];
    g.city.realWeather = false; g.city.weather.force('clear', 48, true);
    g.economy.money = 20000;
    g.races.forced = { site: s, from: 0, to: 6, cars: 9, seed: 4242 };
    // hráč stojí za koncem uličky a dívá se do ní
    g.player.spawn(s.x + Math.sin(s.h) * 16, s.z + Math.cos(s.h) * 16, s.h + Math.PI);
    g.rig.yaw = s.h + Math.PI;
    return s;
  }, siteIndex);
  if (!only) await waitForSim(page, 2, Math.max(30_000, (2) * 6000)); // první snímky dopočítají světlo lamp a okolí
  await draw(false);
  await wait(() => window.game.races.scene?.debug.layout && window.game.races.scene.debug.routes.size === 3 && !window.game.world.pending?.size);
  await waitForSim(page, 6, Math.max(30_000, (6) * 6000));
  await shot('sraz');
  await draw(true);
  const meet = await page.evaluate(async () => {
    const g = window.game, d = g.races.scene.debug;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { cars: d.cars, people: d.people, routes: [...d.routes].map(([k, r]) => [k, r && Math.round(r.length)]), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles };
  });
  await draw(false);
  console.log('sraz', JSON.stringify(meet));
  assert.ok(meet.cars >= 6, 'auta stojí na místě');
  assert.ok(meet.people >= 6 && meet.people <= 17, 'na srazu jsou lidé');
  // zblízka na otevřenou kapotu
  await page.evaluate(() => {
    const g = window.game, c = g.races.scene.debug.layout.cars.find((q) => q.open);
    g.player.spawn(c.x + Math.sin(c.h) * 4.2 + Math.cos(c.h) * 1.6, c.z + Math.cos(c.h) * 4.2 - Math.sin(c.h) * 1.6, c.h + Math.PI);
    g.rig.yaw = c.h + Math.PI;
  });
  await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
  await shot('kapota');
  if (only) {
    assert.deepEqual(errors, [], 'konzole bez chyb');
    console.log('OK, jen sraz');
    await browser.close();
    process.exit(0);
  }

  /** auto hráče u srazu a rozhovor s organizátorem */
  const talk = async () => {
    // po závodě je hráč daleko a sraz se mezitím uklidil: cestou zpátky se postaví znovu
    await page.evaluate((q) => {
      const g = window.game;
      if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
      if (!g.races.scene.debug.layout) g.player.spawn(q.x + Math.sin(q.h) * 16, q.z + Math.cos(q.h) * 16, q.h + Math.PI);
    }, site);
    await wait(() => window.game.races.scene.debug.layout);
    await page.evaluate(async () => {
      const g = window.game, d = g.races.scene.debug, o = d.layout.organiser;
      if (!window.raceCar) {
        const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
        const v = new Vehicle('car', o.x + Math.sin(o.h) * 9, o.z + Math.cos(o.h) * 9, o.h, '#307ba0', true, 'coupe');
        v.owned = v.paid = v.wasDriven = true;
        g.vehicles.addVehicle(v); window.raceCar = v;
      } else window.raceCar.pos.set(o.x + Math.sin(o.h) * 9, g.collision.groundAt(o.x, o.z).y, o.z + Math.cos(o.h) * 9);
      g.player.spawn(o.x + Math.sin(o.h) * 1.4, o.z + Math.cos(o.h) * 1.4, o.h + Math.PI);
    });
    await wait(() => window.game.offers.some((o) => o.label === 'Mluvit s organizátorem') && window.game.races.scene.debug.routes.size === 3);
    await page.evaluate(() => window.game.offers.find((o) => o.label === 'Mluvit s organizátorem').action());
    await page.locator('#dialog').waitFor({ state: 'visible' });
  };
  /** domluví závod daného druhu, nasedne a postaví auto na start */
  const line = async (kind) => {
    await page.locator('#dialog button', { hasText: kind }).first().click();
    await wait(() => window.game.races.scene.debug.deal);
    const money = await page.evaluate(() => window.game.economy.money);
    await page.evaluate(() => {
      const g = window.game, d = g.races.scene.debug.deal, p = g.maps.missionPoint, tr = d.track, at = tr.at(tr.project(p.x, p.z, 5, 30).s), v = window.raceCar;
      g.player.spawn(p.x + 2.5, p.z, 0);
      v.pos.set(p.x, g.collision.groundAt(p.x, p.z).y, p.z); v.heading = at.h; v.speed = 0;
      g.vehicles.enter(v);
      g.rig.yaw = at.h;
    });
    await wait(() => window.game.races.scene.debug.run);
    return money;
  };

  await talk();
  await shot('rozhovor');
  const before = await line('Rozjezd').catch(async () => { await page.keyboard.press('Escape'); throw new Error('rozjezd se nedomluvil'); });
  const grid = await page.evaluate(() => ({ money: window.game.economy.money, open: window.game.races.book.open, locked: window.raceCar.controlsLocked }));
  assert.equal(grid.money, before - grid.open.stake, 'vklad se platí na startu');
  assert.equal(grid.locked, true, 'odpočet drží auto');
  await shot('start');
  // skript vede auto po trati rychlostí, se kterou dojede druhý až první
  await page.evaluate(() => {
    const g = window.game;
    let s = 5, last = g.simTime;
    window.follow = () => {
      const run = g.races.scene?.debug.run;
      if (!run || run.settled) return;
      const dt = g.simTime - last; last = g.simTime;
      if (run.st.phase !== 'countdown') {
        s += Math.min(34, 6 + run.st.t * 5) * dt;
        const at = run.deal.track.at(s, run.deal.track.left[run.deal.track.index(s)]), v = window.raceCar;
        v.pos.set(at.x, g.collision.groundAt(at.x, at.z, v.pos.y + 1).y, at.z); v.heading = at.h; v.speed = 0.01;
        g.player.pos.copy(v.pos);
      }
      requestAnimationFrame(window.follow);
    };
    window.follow();
  });
  await wait(() => window.game.races.scene.debug.run?.st.t > 5);
  await shot('jizda');
  console.log('HUD:', await page.evaluate(() => window.game.races.panel()));
  await wait(() => window.game.races.book.last);
  const result = await page.evaluate(() => ({ book: window.game.races.book, money: window.game.economy.money, locked: window.raceCar.controlsLocked }));
  console.log('výsledek', JSON.stringify(result.book.last));
  assert.equal(result.book.last.end, 'finished');
  assert.equal(result.book.open, null);
  assert.equal(result.locked, false);
  assert.equal(result.money, grid.money + result.book.last.prize);
  await wait(() => window.game.races.scene.debug.run === null, null);
  await page.evaluate(() => { window.game.togglePhone(true); });
  await page.locator('[data-a="races"]').first().click();
  await page.locator('#phone').getByText('Poslední závod').waitFor();
  await shot('telefon');
  await page.evaluate(() => window.game.togglePhone(false));

  // zásah policie: řízení se odemkne, vklad propadne a uloží se
  await talk();
  await line('Sprint');
  await wait(() => window.game.races.scene.debug.run.st.phase === 'running');
  // rychlá jízda se stane hledaností kvůli závodu, závod přitom běží dál
  await page.evaluate(() => {
    const g = window.game, rush = () => { if (g.wanted.state.level > 0) return; window.raceCar.speed = 30; requestAnimationFrame(rush); };
    rush();
  });
  await wait(() => window.game.wanted.state.kind === 'race');
  assert.deepEqual(await page.evaluate(() => [window.game.races.law().status(), window.game.races.scene.racing]), ['pursued', true]);
  // skutečné řízení na místě uprostřed závodu
  assert.equal(await page.evaluate(() => { window.raceCar.speed = 0; return window.game.custody.reportStreetFight({ wantedLevel: 3, role: 'initiator', offence: 'race', severity: 'ordinary' }); }), true);
  await wait(() => window.game.races.book.last.end === 'police');
  assert.equal(await page.evaluate(() => window.game.custody.hasPendingCase), true);
  const police = await page.evaluate(() => {
    const g = window.game; g.save();
    return { saved: g.constructor.loadSave().streetRace, locked: window.raceCar.controlsLocked, point: g.maps.missionPoint };
  });
  assert.equal(police.saved.last.end, 'police');
  assert.equal(police.saved.open, null);
  assert.equal(police.locked, false);
  assert.equal(police.point, null);
  // po vyřízení řízení je hráč volný a nic po závodě nezůstane
  for (let i = 0; i < 4 && await page.evaluate(() => window.game.custody.hasPendingCase); i++) {
    await page.locator('#dialog button').first().click();
    await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  }
  assert.deepEqual(await page.evaluate(() => [window.game.custody.hasPendingCase, window.game.wanted.state.level, window.game.races.law().status()]), [false, 0, 'clear']);

  // z dohledu se vše uklidí
  await page.evaluate((s) => { const g = window.game; g.races.forced = null; g.vehicles.current.speed = 0; g.vehicles.tryExit(); g.player.spawn(s.x + 900, s.z + 900, 0); }, site);
  await wait(() => window.game.races.scene.idle && window.game.vehicles.vehicles.filter((v) => v.queueOnly && v.kind === 'car').length === 0);
  assert.deepEqual(errors, [], 'konzole bez chyb');
  console.log('OK');
} finally { await browser.close(); }
