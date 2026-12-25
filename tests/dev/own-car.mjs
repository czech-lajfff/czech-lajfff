// Jediný klient: nákup přes telefon, skutečný výstup a návrat, obnovení účtenky i vozu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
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
    g.time.seconds = 12 * 3600;
    g.city.weather.force('clear', 999, true);
    g.togglePhone(true);
  });
  const phone = page.locator('#phone');
  const press = a => phone.locator(a).click();
  mkdirSync('test-results/own-car', { recursive: true });
  if (process.env.OWN_MAIN_SHOT) {
    await phone.screenshot({ path: 'test-results/own-car/main.png' });
  } else {
    await press('[data-a=ownCar]');
    await phone.screenshot({ path: 'test-results/own-car/offer.png' });
    const buy = '[data-a=ownBuy][data-v=hatchback]';
    await press(buy);
    await press('[data-a=ownConfirm]');
    assert.equal(await page.evaluate(() => window.game.economy.money), 1500);
    await page.evaluate(() => { window.game.economy.money = 102000; window.game.player.godMode = true; });
    await press(buy);
    await press('[data-a=ownConfirm]');
    assert.equal(await page.evaluate(() => window.game.economy.money), 102000);
    await page.evaluate(() => { window.game.player.godMode = false; });
    await press(buy);
    await press('[data-a=ownCancel]');
    assert.equal(await page.evaluate(() => window.game.economy.money), 102000);
    await press(buy);
    await press('[data-a=ownConfirm]');
    await press('[data-a=ownLocate]');
    const parked = await page.evaluate(async () => {
      const { addDelivery } = await import('/src/save/courierStats.ts');
      const g = window.game, v = g.ownCar.vehicle;
      addDelivery(g.roads.courier.stats, 4, 321);
      g.ownCar.act('ownConfirm'); // opakování požadavku nesmí vytvořit druhé auto
      if (g.vehicles.vehicles.filter(v => v.owned).length !== 1) throw Error('Neplatný počet vlastních vozů');
      if (g.maps.waypoint.x !== v.pos.x || g.economy.money !== 2000) throw Error('Nákup nebo cíl selhal');
      g.togglePhone(false);
      g.vehicles.enter(v);
      // Odstavit na konkrétním rezidentním úseku u Malostranského náměstí.
      const { toLocal } = await import('/src/geo/proj.ts');
      const [x,z] = toLocal(50.0884,14.40560);
      v.pos.set(x,g.terrain.heightAt(x,z),z);
      v.heading = 0.6;
      g.vehicles.tryExit();
      g.togglePhone(true);
      return [x,z];
    });
    await press('[data-a=ownCar]');
    await press('[data-a=ownPay]');
    await page.reload();
    await start();
    const restored = await page.evaluate(() => {
      const g = window.game, v = g.ownCar.vehicle;
      const result = [v.pos.x,v.pos.z,v.heading,v.carSpec.body,g.economy.money,g.ownCar.serialize().ticket];
      const stats = g.roads.courier.stats;
      if (stats.deliveries !== 1 || stats.earned !== 321 || stats.last?.stars !== 4) {
        throw Error('Při obnovení vozu se ztratily statistiky kurýra');
      }
      // Po vypršení: jediná výzva, žádné půjčovné při dalším nastoupení.
      g.time.seconds = 14 * 3600;
      g.vehicles.enter(v); g.vehicles.tryExit(); g.vehicles.enter(v);
      return [...result,g.economy.money];
    });
    assert.deepEqual(restored,[...parked,0.6,'hatchback',1920,true,1170]);
  }
  assert.deepEqual(errors,[]);
  console.log('Telefon, peněženka a opětovné načtení: v pořádku.');
} finally { await browser.close(); }
