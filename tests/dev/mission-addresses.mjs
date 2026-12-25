import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
const b = await launchBrowser();
try {
  const page = await b.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout: 180000 });
  await page.waitForFunction(() => window.game?.roads?.graph && game.world.pois.length);
  await page.evaluate(() => game.roads.courier.makeOffers());
  await page.waitForFunction(() => game.roads.courier.addresses?.size > 0);
  const result = await page.evaluate(() => {
    const { courier, graph } = game.roads;
    const rows = [...courier.addresses.values()];
    let matched = false;
    for (let i = 0; i < 10 && !matched; i++) {
      courier.makeOffers();
      matched = courier.offers.flatMap(o => [o.drop, ...o.extra]).some(drop => rows.some(a =>
        drop.label === a.street + ' ' + a.number && game.places.doors.some(d =>
          a.id.endsWith('/' + d.buildingId) && Math.hypot(d.x - drop.x, d.z - drop.z) <= 4.01 &&
          graph.nearest(d.x, d.z, 'bike', 60, e => graph.nameOf(e) === a.street))));
    }
    courier.addresses.clear();
    courier.makeOffers();
    const drops = courier.offers.flatMap(o => [o.drop, ...o.extra]);
    return { matched, fallback: drops.length >= 2 && drops.every(drop => graph.d.names.includes(drop.label)) };
  });
  assert.deepEqual(result, { matched: true, fallback: true });
  assert.deepEqual(errors, []);
} finally { await b.close(); }
