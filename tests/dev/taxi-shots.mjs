// Stejné stanoviště, kamera u zadních dveří a stav po vyzvednutí na main i na větvi.
import { startGame } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const b = await launchBrowser(), out = 'test-results/taxi';
mkdirSync(out, { recursive: true });
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(120_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174/').href); // výchozí Ultra je na procesoru příliš pomalá
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await giveTaxiPermit(page);
  await page.evaluate(async () => {
    const g = window.game;
    await g.roads.ready;
    g.time.setDate(2026, 12, 10); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    const v = g.vehicles.vehicles.find(v => v.kind === 'taxi' && !v.queueOnly);
    // Volná plocha na Václavském náměstí; stanoviště původních aut někdy sousedí se zdí.
    const x = 475, z = 717;
    g.player.spawn(x, z);
    await g.waitSim(1);
    const spot = g.collision.freeSpot(x, z, 5, 50);
    v.pos.set(spot.x, g.collision.groundAt(spot.x, spot.z).y, spot.z);
    v.heading = 2.4;
    const co = Math.cos(v.heading), si = Math.sin(v.heading);
    g.vehicles.randomRoadPoint = () => ({ x: v.pos.x + co * 3, z: v.pos.z - si * 3 });
    g.vehicles.enter(v);
    g.rig.update = () => {
      g.camera.position.set(v.pos.x + co * 4 - si, v.pos.y + 1.65, v.pos.z - si * 4 - co);
      g.camera.lookAt(v.pos.x, v.pos.y + .85, v.pos.z);
    };
  });
  const old = !!process.env.TAXI_BASELINE;
  let planned;
  if (!old) {
    await page.waitForFunction(() => window.game.taxi.offer);
    planned = await page.evaluate(() => window.game.taxi.offer.metres);
    await page.keyboard.press('KeyE');
  }
  await page.waitForFunction(() => window.game.taxi.dest);
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos;
    return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
  }, null, { timeout: 120000 });
  await waitForSim(page, .8, Math.max(30_000, (.8) * 6000));
  await page.screenshot({path: out + '/' + (old ? 'pred' : 'po') + '.jpg', quality: 91 });
  const counts = await page.evaluate(() => {
    const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false; r.info.reset(); r.render(g.scene, g.camera);
    const {calls, triangles} = r.info.render;
    r.shadowMap.autoUpdate = auto; return {calls, triangles};
  });
  console.log(counts);
  if (!old) {
    const before = await page.evaluate(() => window.game.taxi.meter.metres);
    await page.keyboard.down('KeyW');
    await waitForSim(page, 1.2, Math.max(30_000, (1.2) * 6000));
    await page.keyboard.up('KeyW');
    assert.ok(await page.evaluate(() => window.game.taxi.meter.metres) > before + 1);
    const result = await page.evaluate(() => {
      const g = window.game, v = g.vehicles.current, person = g.taxi.customer;
      const balance = g.economy.money, n = g.missions.taxiStats.completed;
      g.taxi.meter.sample(86400, 0, 0);
      if (g.taxi.meter.fare < 10000) throw Error('Taxametr nepřičetl čekání');
      v.speed = 0;
      // Řízení a přírůstek dráhy výše; příjezdy urychlíme přesunem na zbývající cíle.
      for (let i = 0; i < 2 && g.missions.current; i++) {
        const d = g.taxi.dest;
        v.pos.x = d.x; v.pos.z = d.z; g.taxi.update(.05); g.missions.update(.05);
      }
      return [g.economy.money - balance, g.missions.taxiStats.completed - n,
        g.taxi.customer === null && !!person.target && g.taxi.group.list.includes(person)];
    });
    const cap = Math.round(70 + 42 * planned / 1000) + 14;
    // služební vůz: jízdné je firmy, řidiči zůstane spropitné, mzda přijde na konci směny
    assert.ok(result[0] >= 0 && result[0] <= Math.round(cap * .15));
    assert.deepEqual(result.slice(1), [1, true]);
    const saved = await page.evaluate(() => {
      const g = window.game;
      g.missions.update(1); // již dokončená jízda podruhé neplatí
      g.save();
      return JSON.parse(localStorage.getItem('prague-life-save'));
    });
    assert.equal(saved.v, await page.evaluate(async () => (await import('/src/save/Save.ts')).SAVE_VERSION));
    assert.deepEqual(saved.jobs.stats.taxi, { completed: 1, earned: result[0], lastStars: saved.jobs.stats.taxi.lastStars });
    assert.ok(saved.jobs.stats.taxi.lastStars >= 1 && saved.jobs.stats.taxi.lastStars <= 5);
    assert.equal(saved.jobs.interrupted, null);
    const rating = saved.jobs.ratings.taxi;
    assert.equal(rating.completed, 1);
    assert.equal(rating.pay + rating.tips, result[0]);
    assert.equal(rating.stars, saved.jobs.stats.taxi.lastStars);
    await page.reload();
    await startGame(page, { buttonTimeout: 240000 });
    await page.waitForFunction(() => window.game.started);
    assert.deepEqual(await page.evaluate(() => {
      const g = window.game;
      return [g.economy.money, g.missions.taxiStats, g.missions.ratings.taxi, g.missions.current];
    }), [saved.money, saved.jobs.stats.taxi, rating, null]);
    console.log('Výplata, hvězdy a opětovné načtení v7:', saved.jobs.stats.taxi);
  }
  assert.deepEqual(errors, []);
} finally { await b.close(); }
