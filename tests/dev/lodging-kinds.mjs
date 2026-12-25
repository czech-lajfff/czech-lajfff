import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const Real = Date;
    const reload = sessionStorage.getItem('lodging-reloaded');
    const offset = (reload ? Date.UTC(2026, 5, 16, 8) : Date.UTC(2026, 5, 15, 11)) - Real.now();
    window.Date = class extends Real {
      constructor(...a) { if (a.length) super(...a); else super(Real.now() + offset); }
      static now() { return Real.now() + offset; }
    };
  });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  const start = () => startGame(page, { buttonTimeout: 240_000 });
  await start();
  await clearWeather(page);
  const setTime = (m, d, hour) => page.evaluate(([m, d, hour]) => {
    const g = window.game;
    g.time.setDate(2026, m, d);
    g.time.seconds = hour * 3600;
    g.time.paused = true;
  }, [m, d, hour]);
  const travel = async (kind, place) => {
    await page.evaluate(async place => {
      const { toLocal } = await import('/src/geo/proj.ts');
      window.game.player.spawn(...toLocal(...place), 0);
    }, place);
    await page.waitForFunction(kind => window.game.places.doors.some(d => d.lodging?.kind === kind) && window.game.world.pendingApply === 0, kind, { timeout: 30_000 * T });
  };
  const app = async () => {
    await page.evaluate(() => window.game.togglePhone(true));
    await page.locator('[data-a="lodging"]').click();
  };
  const closePhone = () => page.evaluate(() => window.game.togglePhone(false));
  const read = () => page.evaluate(() => window.game.lodging.serialize());
  const money = n => page.evaluate(n => n === undefined ? window.game.economy.money : (window.game.economy.money = n), n);
  const bookable = kind => page.evaluate(async kind => {
    const g = window.game, { quote, calendarDay } = await import('/src/activities/lodgingLogic.ts');
    const { y, m, d } = g.time.today;
    const day = calendarDay(y, m, d);
    const { x, z } = g.cityPos;
    const dist = d => Math.hypot(d.x - x, d.z - z);
    const doors = g.places.doors.filter(d => d.lodging?.kind === kind).sort((a, b) => dist(a) - dist(b));
    const p = doors.find(d => quote(d.lodging, day, 1).available);
    if (!p) throw Error(`Pro ${kind} není volná nabídka ${d}.${m}.: ${doors.map(d => d.lodging.id).join(',')}`);
    return { id: p.lodging.id, total: quote(p.lodging, day, 1).total };
  }, kind);
  const door = id => page.evaluate(id => {
    const g = window.game, d = g.places.doors.find(d => d.lodging?.id === id);
    const w = g.maps.waypoint;
    const dist = Math.hypot(g.player.pos.x - d.x, g.player.pos.z - d.z);
    if (w ? w.x !== d.x || w.z !== d.z : dist >= 15) throw Error('Cíl není u dveří');
    if (d.lodging.kind === 'apartment' && !g.collision.freeSpot(d.x, d.z, .35, 0)) throw Error('Vstup do apartmánu musí být venku');
    g.player.spawn(d.x, d.z, 0);
  }, id);
  const interact = async label => {
    await page.waitForFunction(label => window.game.offers.some(o => o.label === label), label);
    await page.evaluate(label => window.game.offers.find(o => o.label === label).action(), label);
  };
  const inside = kind => page.waitForFunction(kind => window.game.interiors.current?.type === `lodging:${kind}` && !window.game.fading, kind);
  const outside = () => page.waitForFunction(() => window.game.canTravel);
  const first = () => page.locator('#dialog button').first().click();
  const chooseRoom = async (kind, pos) => {
    await travel(kind, pos);
    const { id, total } = await bookable(kind);
    const before = await money();
    await app();
    await page.locator(`[data-a="lodging-book"][data-v="${id}"]`).click();
    assert.equal((await read())?.id, id);
    await closePhone();
    await door(id);
    await interact('Recepce');
    await first();
    await inside(kind);
    assert.equal(await money(), before - total);
    assert.equal((await read()).kind, kind);
  };

  await money(20000);
  await setTime(6, 15, 16);
  await chooseRoom('hostel', [50.0875, 14.4213]);
  await setTime(6, 16, 10);
  await outside();

  await setTime(6, 16, 16);
  await chooseRoom('guest_house', [50.08597, 14.42136]);
  await setTime(6, 17, 8);
  await page.evaluate(() => {
    const g = window.game, spot = g.interiors.spots.find(s => typeof s.label === 'function' && s.label() === 'Posnídat');
    if (!spot) throw Error('Chybí interakce se snídaní');
    g.energy.level = 50;
    g.player.spawn(spot.x, spot.z);
  });
  await interact('Posnídat');
  const energy = () => page.evaluate(() => window.game.energy.level);
  assert.ok(await energy() > 54);
  await interact('Posnídat');
  assert.ok(await energy() < 56);
  assert.ok((await read()).breakfastDay);
  await setTime(6, 17, 10);
  await outside();

  await setTime(6, 17, 16);
  await chooseRoom('botel', [50.07085, 14.41094]);
  await setTime(6, 18, 10);
  await outside();

  await travel('apartment', [50.07964, 14.41765]);
  await setTime(6, 15, 14);
  const apt = await bookable('apartment'), before = await money();
  await app();
  const pay = page.locator(`[data-a="lodging-book"][data-v="${apt.id}"]`);
  await money(0);
  await pay.click();
  assert.equal(await read(), undefined, 'bez peněz se nevydá kód');
  await money(before);
  await pay.click();
  const msg = await page.locator('#phone p').filter({ hasText: /Kód apartmánu:/ }).innerText();
  const pin = msg.match(/\b\d{4}\b/)[0];
  assert.equal(await money(), before - apt.total);
  await closePhone();
  await door(apt.id);
  await interact('Zámek apartmánu');
  assert.equal(await page.locator('#dialog:not(.hidden)').count(), 0, 'před 15:00 nelze vstoupit');
  await setTime(6, 15, 23.5);
  await interact('Zámek apartmánu');
  await page.locator('#dialog button').filter({ hasText: /\d{4}/ }).filter({ hasNotText: pin }).first().click();
  assert.ok(await page.evaluate(() => window.game.canTravel), 'chybný kód neotevírá dveře');
  await interact('Zámek apartmánu');
  await page.locator('#dialog button').filter({ hasText: pin }).click();
  await inside('apartment');
  assert.equal(await money(), before - apt.total, 'u dveří se neplatí podruhé');
  // První ruční uložení může připsat odměnu Výletu; porovnávej přesný zůstatek ze savu.
  const stored = await page.evaluate(() => {
    window.game.save(true);
    return window.game.constructor.loadSave();
  });
  assert.equal(stored.lodging.v, 2);
  // Načtení má skutečný pražský čas z init skriptu, nikoli ručně nastavených 23:30.
  await page.evaluate(() => sessionStorage.setItem('lodging-reloaded', '1'));
  await page.reload();
  await start();
  await inside('apartment');
  assert.equal(await money(), stored.money);
  await setTime(6, 16, 10.5);
  assert.ok(await page.evaluate(() => window.game.lodging.hasKey));
  await setTime(6, 16, 11);
  await outside();

  await travel('camp_site', [50.1171782, 14.4271570]);
  const tentVisible = () => page.evaluate(() => !!window.game.scene.getObjectByName('lodging:tent')?.visible);
  await setTime(4, 30, 14);
  await app();
  assert.equal(await page.locator('#phone b').filter({ hasText: /Kemp/ }).count(), 0);
  assert.equal(await tentVisible(), false);
  await closePhone();
  await setTime(6, 16, 14);
  const camp = await bookable('camp_site'), campMoney = await money();
  await app();
  await page.locator(`[data-a="lodging-book"][data-v="${camp.id}"]`).click();
  await closePhone();
  await door(camp.id);
  await interact('Stan v kempu');
  await first();
  assert.equal(await money(), campMoney - camp.total);
  assert.ok(await tentVisible());
  assert.ok(await page.evaluate(() => window.game.outdoors));
  await interact('Stan v kempu');
  assert.equal(await page.evaluate(() => window.game.constructor.loadSave().energy.rest), 'sleep');
  await setTime(6, 17, 10);
  await page.waitForFunction(() => !window.game.hud.dialogOpen && !window.game.lodging.hasKey);

  assert.deepEqual(errors, []);
  console.log('Hostel, penzion se snídaní, botel, kód apartmánu včetně reloadu a sezónní stan prošly bez chyb v konzoli.');
} finally {
  await browser.close();
}
