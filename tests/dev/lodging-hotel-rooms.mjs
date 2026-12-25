// Všechny čtyři hotelové třídy: rating dveří, lokalizace odhadu a skutečný render pokoje.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.env.LODGING_HOTEL_SHOTS ?? 'test-results/lodging-hotel-rooms';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 680 }, locale: 'en-GB' });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240_000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    document.querySelectorAll('#hud, #minimap, #hud-help, #loading, #fade, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  });
  const ratingInfo = await page.evaluate(async () => {
    const { tIn } = await import('/src/i18n/index.ts');
    const g = window.game;
    const hotels = g.places.doors.filter(d => d.lodging?.kind === 'hotel');
    if (!hotels.length || hotels.some(d => ![2, 3, 4, 5].includes(d.lodging.stars))) throw Error('Hotelové dveře nemají třídu');
    const en = g.lodging.open()[1];
    return { hotels: hotels.length, estimated: hotels.filter(d => d.lodging.starsSource === 'estimate').length,
      tagged: hotels.filter(d => d.lodging.starsSource === 'osm').length, cs: tIn('cs', 'lodging.ratingEstimate'), en };
  });
  assert.ok(ratingInfo.estimated > 0, 'V okolí se zobrazí anonymní odhadovaná třída');
  assert.ok(ratingInfo.tagged > 0, 'Pražské hotelové značky stars se přenesly z OSM');
  assert.equal(ratingInfo.cs, 'odhad');
  assert.match(ratingInfo.en, /estimate/);

  const builders = await page.evaluate(async () => {
    const { lodgingRoom } = await import('/src/interiors/lodgingRooms.ts');
    return [2, 3, 4, 5].map(stars => window.game.interiors.custom.has(lodgingRoom('hotel', stars)));
  });
  assert.deepEqual(builders, [true, true, true, true]);

  for (const stars of [2, 3, 4, 5]) {
    const actual = await page.evaluate(async stars => {
      const g = window.game;
      const { buildHotelRoom } = await import('/src/interiors/hotelRoom.ts');
      const room = buildHotelRoom(stars, () => {}, () => {}, () => {});
      const plan = room.scene.getObjectByName('lodging:hotel-room').userData.hotelPlan;
      g.renderer.setAnimationLoop(null);
      g.camera.parent?.remove(g.camera);
      g.camera.position.set(0, 1.65, plan.depth / 2 - .55);
      g.camera.lookAt(0, 1.1, -plan.depth / 2 + 1.65);
      g.renderer.render(room.scene, g.camera);
      const mesh = room.scene.getObjectByName('lodging:hotel-room');
      return { grade: mesh.userData.hotelStars, plan, vertices: mesh.geometry.attributes.position.count,
        spots: room.spots.length, collision: room.collision !== undefined };
    }, stars);
    assert.equal(actual.grade, stars);
    assert.ok(actual.vertices > 0 && actual.spots >= 2 && actual.collision);
    const screenshotDir = `${out}/${stars}-star`;
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: `${screenshotDir}/hotel-room.jpg`, type: 'jpeg', quality: 92 });
    console.log(`hotel ${stars}★: ${JSON.stringify({ plan: actual.plan, vertices: actual.vertices })}`);
  }
  assert.deepEqual(errors, []);
  console.log(`Třídy z OSM/odhadu (${ratingInfo.tagged} / ${ratingInfo.estimated}), překlady a čtyři pokoje prošly bez chyb.`);
} finally {
  await browser.close();
}
