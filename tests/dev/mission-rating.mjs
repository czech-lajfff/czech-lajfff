import { startGame } from '../lib/start-game.mjs';
import { courierRun } from './lib/courier-run.mjs';
// Kontrola účtu po dokončení rozvozu s evidovaným nárazem.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started && window.game.vehicles.vehicles.some(v => v.kind === 'taxi'));
  await page.evaluate(async () => {
    const g = window.game, courier = g.roads.courier;
    await g.roads.ready;
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const van = new Vehicle('van', g.player.pos.x, g.player.pos.z, 0, '#fff', true);
    g.vehicles.addVehicle(van);
    g.vehicles.enter(van);
    courier.makeOffers();
    const [parcel] = courier.offers;
    courier.accept(parcel);
    if (courier.order) throw Error('Dodávka dostupná před povýšením');
    const { recordRating } = await import('/src/missions/rating.ts');
    for (let i = 0; i < 15; i++) recordRating(g.missions.ratings, 'courier', { stars: 4, pay: 10, tip: 0 });
    courier.accept(parcel);
    if (!courier.order) throw Error('Dodávka nedostupná po povýšení');
    g.missions.interrupt();
    g.vehicles.tryExit();
    delete g.missions.ratings.courier;
  });
  const { base, reward, deliveries } = await page.evaluate(courierRun, true);
  const row = await page.evaluate(() => {
    game.save();
    return JSON.parse(localStorage.getItem('prague-life-save')).jobs.ratings.courier;
  });
  assert.equal(deliveries, 1);
  assert.equal(reward, base - 16);
  assert.deepEqual(row, { completed: 1, stars: 3, pay: reward, tips: 0, career: { recent: [3], senior: false, bestStars: 3, bestPay: reward } });
  assert.deepEqual(errors, []);
  console.log('Rozvoz po nárazu: obě škody odečteny, bez spropitného, jediný zápis ve statistikách.');
} finally { await b.close(); }
