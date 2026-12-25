// #557: skutečný výpis telefonu ve třech čtvrtích a návrat k uložené rezervaci mimo pilot.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const PILOT = [
  { title: 'Nové Město', center: [50.07964, 14.41765], count: 3, ids: [6461391959, 3416103237, 3726736987, 6638346676] },
  { title: 'Žižkov', center: [50.08425, 14.44982], count: 2, ids: [6258112685, 7027167785, 12792080101] },
  { title: 'Smíchov', center: [50.07620, 14.40660], count: 1, ids: [12197822388, 13755919301] },
];
const OUTSIDE = [50.09959, 14.38973]; // Dejvice
const browser = await launchBrowser();

try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 12, 10]);
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  const start = () => startGame(page, { buttonTimeout: 60_000 * T });
  await start();
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 16 * 3600;
    g.time.paused = true;
    g.economy.money = 20000;
  });
  const visit = async center => {
    const position = toLocal(...center);
    await page.evaluate(pos => {
      const g = window.game;
      g.togglePhone(false);
      g.player.spawn(...pos, 0);
    }, position);
    await page.waitForFunction(([x, z]) => {
      const g = window.game;
      return g.world.isAreaLoaded(x, z, 400) && !g.world.pendingApply;
    }, position, { timeout: 60_000 * T });
    await page.evaluate(pos => {
      window.game.player.spawn(...pos, 0);
      window.game.togglePhone(true);
    }, position);
    await page.locator('[data-a="lodging"]').click();
  };
  const rooms = kind => page.locator(`#phone [data-lodging-kind="${kind}"]`);
  const offerIds = kind => rooms(kind).locator('[data-a="lodging-map"]').evaluateAll(nodes => nodes.map(n => Number(n.dataset.v)));
  const read = () => page.evaluate(() => JSON.parse(JSON.stringify(window.game.lodging.serialize() ?? null)));

  for (const { title, center, count, ids } of PILOT) {
    await visit(center);
    const note = page.locator('#phone [data-lodging-supply="ipr-reference"]');
    assert.ok((await note.innerText()).includes(title), title);
    const apartments = await offerIds('apartment');
    assert.equal(apartments.length, count, title);
    assert.ok(apartments.every(id => ids.includes(id)), `${title}: výběr z místních doložených apartmánů`);
    const hotels = await rooms('hotel').count(), hostels = await rooms('hostel').count();
    assert.ok(hotels > 0 && hostels > 0, `${title}: základní hotelová a hostelová nabídka`);
    console.log(`${title}: apartmány ${apartments.length}, hotely ${hotels}, hostely ${hostels}`);
  }

  await visit(PILOT[0].center);
  await page.locator('#phone [data-a="lodging-nights"][data-v="2"]').click();
  const book = rooms('apartment').locator('[data-a="lodging-book"]').first();
  const id = Number(await book.getAttribute('data-v'));
  await book.click();
  const paid = await read();
  assert.ok(paid?.paid && paid.id === id && paid.kind === 'apartment' && paid.v === 2);
  assert.equal(paid.nights, 2);

  await visit(OUTSIDE);
  assert.ok((await page.locator('#phone [data-lodging-supply="default"]').innerText()).includes('podle vzdálenosti'));
  assert.equal(await page.evaluate(id => window.game.places.doors.some(d => d.lodging?.id === id), id), false);
  await page.locator(`#phone [data-a="lodging-map"][data-v="${id}"]`).click();
  assert.deepEqual(await page.evaluate(() => {
    const { x, z } = window.game.maps.waypoint;
    return { x, z };
  }), paid.entrance, 'navigace míří k uloženým dveřím i po odnačtení dlaždice');
  assert.deepEqual(await read(), paid);
  await page.evaluate(() => window.game.save(true));
  assert.deepEqual(await page.evaluate(() => window.game.constructor.loadSave().lodging), paid);
  await page.reload();
  await start();
  await page.waitForFunction(() => window.game.started);
  assert.deepEqual(await read(), paid, 'změna oblasti a načtení zachovají rezervaci');
  assert.deepEqual(errors, []);
  console.log('✓ Tři místní výpisy, výchozí nabídka a zachovaná rezervace po načtení.');
} finally {
  await browser.close();
}
