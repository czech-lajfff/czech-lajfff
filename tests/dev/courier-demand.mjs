// Poptávka kurýra: stejná herní minuta a semínko dávají stejné nabídky; hodina, den a počasí mění jejich počet.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1100, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180000 });
  await clearWeather(page);

  const result = await page.evaluate(async () => {
    const g = window.game, c = g.roads.courier, weather = g.weather;
    await g.roads.ready;
    if (weather.seed !== g.city.weather.serialize().seed) throw Error('Weather seed in GameCtx is not the saved city seed');
    g.player.spawn(0, 0);
    g.time.setDate(2026, 6, 15); // Monday; weekday is local game date.
    g.time.seconds = 12 * 3600;
    g.time.paused = true;
    const { Weather } = await import('/src/city/Weather.ts');
    const weatherHour = Weather.absHour(g.time.day, g.time.seconds);
    weather.restore({ ...weather.serialize(), seed: 91, segs: [] }, weatherHour, weatherHour);
    if (weather.seed !== 91) throw Error('The deterministic weather seed was not restored');
    weather.force('clear', 48, true);
    weather.temp = 21;

    const snapshot = () => c.offers.map(o => ({
      id: o.id,
      shop: o.shop.label,
      shopPoint: [o.shop.x, o.shop.z],
      drops: [o.drop, ...o.extra].map(d => [d.label, d.x, d.z]),
    }));
    const lunch = c.makeOffers(), firstList = snapshot();
    const repeated = c.makeOffers(), repeatedList = snapshot();
    g.time.seconds = 3 * 3600;
    const night = c.makeOffers();
    const nightCount = c.offers.length;
    g.time.seconds = 10 * 3600;
    weather.force('clear', 48, true);
    weather.temp = 21;
    const dry = c.makeOffers();
    weather.force('rain', 48, true);
    weather.temp = 21;
    const rain = c.makeOffers();
    weather.force('clear', 48, true);
    weather.temp = -2;
    const frost = c.makeOffers();

    // The phone uses t() in both dictionaries; force the real app path, not a test-only label.
    g.time.seconds = 12 * 3600;
    weather.force('clear', 48, true);
    weather.type = 'clear';
    weather.kind = 'clear';
    weather.temp = 21;
    c.makeOffers();
    g.setSettings({ ...g.settings, language: 'cs' });
    g.phone.toggle(true);
    document.querySelector('#phone [data-a="courier"]')?.click();
    const cs = document.querySelector('#phone .courier-demand')?.textContent ?? '';
    g.setSettings({ ...g.settings, language: 'en' });
    g.phone.refresh();
    const en = document.querySelector('#phone .courier-demand')?.textContent ?? '';
    g.setSettings({ ...g.settings, language: 'cs' });
    g.phone.refresh();
    return {
      lunch, night, dry, rain, frost, repeated, firstList, repeatedList, cs, en,
      countLunch: firstList.length, countNight: nightCount, seed: weather.seed,
    };
  });

  assert.ok(result.lunch.intensity > result.night.intensity, JSON.stringify(result));
  assert.ok(result.countLunch > result.countNight, JSON.stringify(result));
  assert.equal(result.repeated.offers, result.lunch.offers);
  assert.deepEqual(result.repeatedList, result.firstList, 'reopening the same offer window must be stable');
  assert.ok(result.rain.intensity > result.dry.intensity, JSON.stringify(result));
  assert.ok(result.rain.offers >= result.dry.offers, JSON.stringify(result));
  assert.ok(result.frost.intensity > result.dry.intensity, JSON.stringify(result));
  assert.match(result.cs, /Poptávka:/);
  assert.match(result.en, /Demand:/);
  assert.ok(result.night.offers < result.lunch.offers, JSON.stringify(result));
  assert.deepEqual(errors, []);

  if (process.env.COURIER_DEMAND_SHOT) await page.screenshot({ path: process.env.COURIER_DEMAND_SHOT });
  console.log('Nabídky kurýra:', {
    noon: result.lunch, night: result.night, dry: result.dry, rain: result.rain, frost: result.frost,
    cs: result.cs, en: result.en, seed: result.seed, stable: result.firstList.length === result.repeatedList.length,
  });
} finally {
  await b.close();
}
