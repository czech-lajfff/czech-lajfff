// Jedna relace: obě adventní zahrádky, srážky, konec programu a změna dne bez načtení dlaždice.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, timezoneId: 'America/New_York' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // Řídíme zdroj skutečných hodin, nikoli GameTime. New York je v jiném pásmu než Praha.
  await page.addInitScript(() => {
    window.winterClock = Date.parse('2026-12-19T13:59:59Z');
    Date.now = () => window.winterClock;
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30_000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.city.weather.climateTemp = () => 4;
    g.city.weather.force('clear', 999, true);
    window.gardenCheck = (id) => {
      const sys = g.beerGardens, garden = sys.places.find((p) => p.id === id);
      const taken = (tables) => {
        const keys = new Set(tables.flatMap((t) => t.seats.map((s) => s.key)));
        return g.seated.list.filter((p) => keys.has(p.seed)).length;
      };
      let pieces = 0;
      sys.collect(garden.stall.x, garden.stall.z, 0, () => pieces++);
      return {
        layout: garden.layout ?? null, pieces,
        collision: g.collision.tileSegs.get(`garden:beer:${id}`)?.length ?? 0,
        outside: taken(garden.winter), inside: taken(garden.tent.filter((t) => t.covered)),
      };
    };
  });

  async function scene(day, hour, weather = 'clear') {
    await page.evaluate(({ day, hour, weather }) => {
      const { time, city } = window.game;
      time.paused = true;
      if (day !== null) time.setDate(2026, 12, day);
      time.seconds = hour * 3600;
      city.weather.force(weather, 999, true);
    }, { day, hour, weather });
  }

  async function arrive(xz) {
    await page.evaluate(([x, z]) => {
      const g = window.game;
      g.player.spawn(x, z, 0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, xz);
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.isAreaLoaded(p.x, p.z, 140) && !g.world.pendingApply;
    }, null, { timeout: 60_000 * T });
  }

  async function wait(id, layout, outside, inside, pieces, collision) {
    await page.waitForFunction(({ id, layout, outside, inside }) => {
      const r = window.gardenCheck(id);
      return r.layout === layout && (outside ? r.outside > 0 : r.outside === 0) && (inside ? r.inside > 0 : r.inside === 0);
    }, { id, layout, outside, inside }, { timeout: 15_000 * T }).catch(async (err) => {
      console.error(id, layout, await page.evaluate((id) => window.gardenCheck(id), id));
      throw err;
    });
    const data = await page.evaluate((id) => window.gardenCheck(id), id);
    assert.equal(data.pieces, pieces);
    assert.equal(data.collision, collision);
    console.log(id, data);
  }

  await arrive(toLocal(50.09612, 14.42537));
  async function live(instant, day, seconds) {
    await page.evaluate((instant) => { window.winterClock = Date.parse(instant); }, instant);
    await page.waitForFunction(({ day, seconds }) => {
      const { time } = window.game;
      return time.live && time.today.d === day && time.seconds === seconds;
    }, { day, seconds }, { timeout: 15_000 * T });
  }
  await live('2026-12-19T13:59:59Z', 19, 15 * 3600 - 1);
  await wait('letna', null, false, false, 0, 0);
  await live('2026-12-19T14:00:00Z', 19, 15 * 3600);
  await wait('letna', 'kiosk', true, false, 7, 28);
  await live('2026-12-19T17:00:00Z', 19, 18 * 3600);
  await wait('letna', null, false, false, 0, 0);
  await live('2026-12-19T22:59:59Z', 19, 86399);
  await live('2026-12-19T23:00:00Z', 20, 0);
  await wait('letna', null, false, false, 0, 0);
  await live('2026-12-20T14:00:00Z', 20, 15 * 3600);
  await wait('letna', 'kiosk', true, false, 7, 28);
  await live('2026-12-20T15:00:00Z', 20, 16 * 3600);
  await wait('letna', null, false, false, 0, 0);

  await scene(19, 14.9);
  await wait('letna', null, false, false, 0, 0);
  await scene(null, 15.25);
  await wait('letna', 'kiosk', true, false, 7, 28);
  await scene(null, 15.25, 'rain');
  await wait('letna', 'kiosk', false, false, 7, 28);
  await scene(null, 18);
  await wait('letna', null, false, false, 0, 0);

  await arrive(toLocal(50.08028, 14.44284));
  await scene(19, 15.25);
  await wait('riegrovy', 'tent', true, true, 8, 31);

  const money = await page.evaluate(async () => {
    (await import('/src/i18n/index.ts')).setLanguage('cs');
    window.game.phone.toggle(true);
    return window.game.economy.money;
  });
  await page.locator('#phone [data-a="attractions"]').click();
  const phone = page.locator('#phone');
  assert.match(await phone.innerText(), /Adventní program · Riegrovy sady[\s\S]*19\. prosince 2026 · 14:00–17:00[\s\S]*250\s+Kč za dítě/);
  assert.match(await phone.innerText(), /Vstup zdarma/);
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('en'));
  assert.match(await phone.innerText(), /Advent programme · Rieger Gardens[\s\S]*19 December 2026 · 14:00–17:00[\s\S]*CZK\s+250 per child/);
  assert.match(await phone.innerText(), /Free admission/);
  assert.equal(await page.locator('#phone [data-a="buy"]').count(), 0);
  await page.evaluate(() => window.game.phone.toggle(false));

  await scene(null, 15.25, 'rain');
  await wait('riegrovy', 'tent', false, true, 8, 31);
  // Přejdeme přes půlnoc na další den bez teleportu či načtení nové dlaždice.
  await page.evaluate(() => {
    const { time } = window.game;
    time.seconds = 86399;
    time.advance(2);
    // V 15:15 by byl včerejší program ještě aktivní; dnešní den ho nesmí převzít.
    time.seconds = 15.25 * 3600;
  });
  await wait('riegrovy', null, false, false, 0, 0);
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('#phone [data-a="attractions"]').click();
  assert.doesNotMatch(await phone.innerText(), /Advent programme · Rieger Gardens/);
  assert.equal(await page.evaluate(() => window.game.economy.money), money);
  await page.evaluate(() => window.game.phone.toggle(false));

  await scene(13, 14.5);
  await wait('riegrovy', 'garland', true, false, 7, 32);
  // A/B v téže scéně, ze stejné kamery a se stejnými dlaždicemi: bez příspěvku zdroje a s ním.
  // Jinak do počtů mezi samostatnými běhy vstupují např. pohyb postav a jiné LOD.
  await scene(19, 15.25);
  await arrive(toLocal(50.08745, 14.42095));
  const oldTown = () => page.evaluate(() => {
    const g = window.game, p = g.player.pos, c = g.camera.position;
    const gardens = g.beerGardens, furniture = g.furniture, collect = gardens.collect;
    let seats = 0;
    gardens.forEachSeat(p.x, p.z, 72, () => seats++);
    const countTriangles = () => {
      furniture.rebuild(c.x, c.z);
      return furniture.mesh.geometry.drawRange.count / 3;
    };
    const withGardens = countTriangles();
    gardens.collect = () => {};
    try {
      return { seats, withGardens, withoutGardens: countTriangles() };
    } finally {
      gardens.collect = collect;
    }
  });
  async function compareFurniture(label) {
    const { seats, withGardens, withoutGardens } = await oldTown();
    assert.equal(seats, 0);
    assert.ok(withGardens > 0, 'dávka má obsahovat běžný mobiliář');
    assert.equal(withGardens, withoutGardens, 'zahrádky do dávky nepřidají žádné trojúhelníky');
    console.log(`Staroměstské nám., ${label}: dávka bez zdroje → se zdrojem ${withoutGardens} → ${withGardens} trojúhelníků`);
  }
  await compareFurniture('advent');
  await scene(31, 23.5);
  await page.waitForFunction(() => window.game.beerGardens.places.every((p) => p.layout === undefined));
  await compareFurniture('Silvestr');
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
} finally {
  await browser.close();
}
