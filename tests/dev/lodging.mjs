// Jediný klient: skutečné tlačítko aplikace, interakce u načtených dveří, uložení a návrat.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
async function run() {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  const start = () => startGame(page, { buttonTimeout: 240000 });
  await start();
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 16 * 3600;
    g.city.weather.force('clear', 999, true);
    g.economy.money = 20000;
    g.togglePhone(true);
  });
  const shot = async name => {
    mkdirSync('test-results/lodging', { recursive: true });
    await page.locator('#phone').screenshot({ path: `test-results/lodging/${name}.png` });
  };
  if (process.env.LODGING_MAIN_SHOT) {
    await shot('main');
    return;
  }
  await page.locator('[data-a="lodging"]').click();
  await shot('app');
  await page.locator('[data-a="lodging-nights"][data-v="2"]').click();
  const hotel = page.locator('#phone p').filter({ has: page.locator('b', { hasText: /^Hotel / }) });
  const book = hotel.locator('[data-a="lodging-book"]').first(), id = Number(await book.getAttribute('data-v'));
  await book.click();
  const expected = await page.evaluate(async id => {
    const g = window.game, d = g.places.doors.find(d => d.lodging?.id === id);
    if (g.maps.waypoint?.x !== d.x || g.maps.waypoint?.z !== d.z) throw Error('Cíl není u dveří');
    g.togglePhone(false);
    g.player.spawn(d.x, d.z);
    const { quote, calendarDay } = await import('/src/activities/lodgingLogic.ts');
    return quote(d.lodging, calendarDay(2026,12,10), 2).total;
  }, id);
  const hotelStars = await page.evaluate(id => window.game.places.doors.find(d => d.lodging?.id === id).lodging.stars, id);
  await page.waitForFunction(() => window.game.offers.some(o => o.label === 'Recepce'));
  await page.evaluate(() => window.game.offers.find(o => o.label === 'Recepce').action());
  await page.locator('#dialog button').first().click();
  const inside = () => page.waitForFunction(() => window.game.interiors.current?.type?.startsWith('lodging:hotel:') && !window.game.fading);
  await inside();
  assert.equal(await page.evaluate(() => window.game.economy.money), 20000 - expected);
  // živý výhled z hotelu, šatna u skříně a nabídka prodloužení v telefonu
  await page.waitForFunction(() => window.game.interiors.windowView?.captures > 0);
  await page.screenshot({ path: 'test-results/lodging/pokoj.png' });
  await page.evaluate(() => window.game.interiors.onDress());
  assert.ok(await page.evaluate(() => window.game.lookMenu.open), 'šatna neotevřela vzhled');
  await page.screenshot({ path: 'test-results/lodging/satna.png' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.game.lookMenu.open);
  await page.evaluate(() => window.game.togglePhone(true));
  await page.locator('[data-a="lodging"]').click();
  assert.ok(['offer', 'full'].includes(await page.locator('[data-lodging-extend]').getAttribute('data-lodging-extend')));
  await shot('prodlouzeni');
  await page.evaluate(() => window.game.togglePhone(false));
  await page.evaluate(() => window.game.interiors.onSleep());
  assert.equal(await page.evaluate(() => window.game.constructor.loadSave().energy.rest), 'sleep');
  // Původní save z etapy I neukládal verzi, typ ani souřadnice dveří.
  await page.evaluate(() => {
    const key = 'prague-life-save', save = JSON.parse(localStorage.getItem(key));
    const { id, day, nights, paid, inside } = save.lodging;
    save.lodging = { id, day, nights, paid, inside };
    localStorage.setItem(key, JSON.stringify(save));
  });
  await page.reload();
  await start();
  await inside();
  assert.equal(await page.evaluate(() => window.game.lodging.serialize()?.v), 2);
  assert.equal(await page.evaluate(() => window.game.lodging.serialize()?.hotelStars), hotelStars);
  assert.equal(await page.evaluate(() => window.game.economy.money), 20000 - expected);
  await page.evaluate(() => {
    window.game.time.setDate(2026,12,12);
    window.game.time.seconds = 10 * 3600;
  });
  await page.waitForFunction(() => window.game.canTravel && !window.game.lodging.hasKey);
  // Zmeškaný odjezd: volnou noc lze doplatit, dokud recepce nepřijímá další hosty.
  await page.evaluate(() => window.game.togglePhone(true));
  await page.locator('[data-a="lodging"]').click();
  const late = page.locator('[data-lodging-extend="late"]');
  if (await late.count()) {
    await shot('zmeskany-odjezd');
    await late.locator('[data-a="lodging-extend"]').click();
    assert.ok(await page.evaluate(() => window.game.lodging.hasKey));
    await page.evaluate(() => { window.game.time.setDate(2026,12,13); window.game.time.seconds = 10 * 3600; });
    await page.waitForFunction(() => !window.game.lodging.hasKey);
    console.log('Doplacení zmeškané noci prošlo.');
  } else console.log('Další noc je obsazená, doplacení se nenabízí.');
  await page.evaluate(() => window.game.togglePhone(false));
  // Dnešní export nemá samostatnou kategorii plovoucích hotelů: ověř i cíleně
  // doplněné dveře na břehu, ne jen přítomnost překladů v aplikaci.
  const kinds = await page.evaluate(() => [...new Set(window.game.places.doors.map(d => d.lodging?.kind))]);
  for (const kind of ['hotel', 'hostel', 'guest_house']) assert.ok(kinds.includes(kind), kind);
  await page.evaluate(async () => {
    const { toLocal } = await import('/src/geo/proj.ts');
    window.game.player.spawn(...toLocal(50.0708503, 14.4109380));
    window.game.time.seconds = 16 * 3600;
  });
  await page.waitForFunction(() => window.game.places.doors.some(d => d.lodging?.kind === 'botel'));
  await page.evaluate(() => window.game.togglePhone(true));
  await page.locator('[data-a="lodging"]').click();
  assert.ok(await page.locator('#phone b', { hasText: /^Botel$/ }).count());
  assert.deepEqual(errors, []);
  console.log('Rezervace, navigace, úhrada, spánek, obnovení pokoje a odjezd v 10:00 prošly.');
}
try { await run(); } finally { await browser.close(); }
