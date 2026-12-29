// Jediný klient: smlouva z telefonu, dveře, šatna, spánek, návrat a obnova nájmu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  const start = () => startGame(page, { buttonTimeout: 240000 });
  await start();
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 12 * 3600;
    g.city.weather.force('clear', 99, true);
    g.togglePhone(true);
  });

  if (process.env.FLAT_SHOT) {
    // Tentýž objektiv a stanoviště; na main srovnáváme dosavadní kapesní ubytování.
    const { png, calls, triangles } = await page.evaluate(() => {
      const g = window.game, camera = g.camera.clone();
      const { scene } = g.interiors.build('hotel', '', 2, undefined, !!g.flats);
      camera.position.set(0, 1.65, 2.8);
      camera.lookAt(0, .95, -2.6);
      g.renderer.render(scene, camera);
      return { png: g.renderer.domElement.toDataURL(), ...g.renderer.info.render };
    });
    mkdirSync('test-results/flat', { recursive: true });
    writeFileSync('test-results/flat/' + process.env.FLAT_SHOT + '.png', Buffer.from(png.split(',')[1], 'base64'));
    console.log('Pokoj bez postav:', calls, 'volání,', triangles, 'trojúhelníků.');
  }
  if (!process.env.FLAT_MAIN) {
    const button = a => page.locator('[data-a="' + a + '"]').first();
    await button('flats').click();
    await button('flat-rent').click(); await button('flat-confirm').click();
    assert.equal(await page.evaluate(() => !!window.game.flats.property), false);
    await page.evaluate(() => { window.game.economy.money = 40000; });
    await button('flat-rent').click(); await button('flat-confirm').click();
    await button('flat-park').click();
    assert.deepEqual(await page.evaluate(() => {
      const g = window.game, f = g.flats.property;
      return [g.maps.waypoint.x === f.parking.x, g.maps.waypoint.z === f.parking.z, g.economy.money];
    }), [true,true,24640]);
    await page.evaluate(() => {
      const g = window.game, f = g.flats.property;
      g.togglePhone(false); g.player.spawn(f.x, f.z);
    });
    await page.waitForFunction(() => window.game.offers.some(o => o.label.includes('Vinohradech')));
    await page.evaluate(() => window.game.offers.find(o => o.label.includes('Vinohradech')).action());
    const inside = () => page.waitForFunction(() => window.game.interiors.current?.type === 'flat' && !window.game.fading);
    await inside();
    await page.evaluate(() => window.game.togglePhone(true));
    await button('flats').click();
    await button('flat-dress').click();
    await page.locator('#look-menu').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.game.interiors.onSleep());
    assert.equal(await page.evaluate(() => window.game.constructor.loadSave().energy.rest), 'sleep');
    assert.match(await page.locator('#dialog').innerText(), /Spíš v pokoji/);
    await page.reload(); await start(); await inside();
    assert.equal(await page.evaluate(() => window.game.economy.money), 24640);
    await page.evaluate(() => window.game.time.setDate(2027,1,10));
    await page.waitForFunction(() => window.game.economy.money === 9280);
    // Načti už zaplacené výročí ke stejnému pražskému dni, bez další splátky.
    await page.reload(); await start(); await inside();
    await page.evaluate(() => { const g = window.game; g.time.setDate(2027, 1, 10); });
    await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
    assert.deepEqual(await page.evaluate(() => {
      const g = window.game, p = g.flats.property.parking;
      return [g.economy.money, g.vehicles.reservedSlot === [p.x, p.z].map(n => Math.round(n * 10)).join(',')];
    }), [9280, true]);
    await page.evaluate(() => {
      const g = window.game;
      g.interiors.onSleep();
      if (!g.sleeping) throw Error('Spánek před splatností nezačal');
      g.time.setDate(2027, 2, 10);
    });
    await page.waitForFunction(() => window.game.canTravel && !window.game.flats.property);
    assert.equal(await page.evaluate(() => window.game.economy.money), 9280);
    assert.deepEqual(await page.evaluate(() => {
      const g = window.game, save = g.constructor.loadSave();
      return [g.sleeping, g.hud.dialogOpen, !!g.vehicles.reservedSlot, !!save.flat, save.energy.rest, save.money];
    }), [false, false, false, false, 'awake', 9280]);
    await page.evaluate(() => { window.game.economy.money = 6000000; window.game.togglePhone(true); });
    await button('flats').click();
    await button('flat-buy').click(); await button('flat-cancel').click();
    assert.equal(await page.evaluate(() => window.game.economy.money), 6000000);
    await button('flat-buy').click(); await button('flat-confirm').click();
    await page.reload(); await start();
    assert.deepEqual(await page.evaluate(() => [window.game.flats.serialize().tenure, window.game.economy.money]), ['owned', 407760]);
    // Lampy jsou generované až za běhu; stejně jako freeVehicleSpawn zkontrolujeme
    // všechny prodávané karoserie na stáních obou bytů po načtení scény i lamp.
    const flats = await page.evaluate(async () => (await import('/src/activities/flatLogic.ts')).FLATS);
    for (const f of flats) {
      await page.evaluate(({ x, z, parking }) => {
        const g = window.game;
        g.roads.traffic.enabled = false;
        g.player.spawn(x, z); g.rig.target.copy(g.player.pos); g.rig.snap();
        g.vehicles.reserveSlot([parking.x, parking.z].map(n => Math.round(n * 10)).join(','));
      }, f);
      // Na pomalém stroji může fronta lamp postupovat déle než výchozích 60 s.
      // Bez pokroku ji nenecháme čekat neomezeně; celkový limit zachytí i cyklus.
      const started = Date.now();
      let changed = started, previous = '';
      for (;;) {
        const status = await page.evaluate(({ x, z }) => {
          const g = window.game, lamps = g.city.lamps;
          return { ready: g.world.travelReady(x, z, 600), missing: g.world.missingAround(x, z, 600).missing,
            lod: g.world.lodPending, pending: lamps.pending, job: lamps.job?.key ?? null };
        }, f);
        if (status.ready && status.lod === 0 && status.pending === 0) break;
        const now = Date.now(), current = JSON.stringify(status);
        if (current !== previous) { previous = current; changed = now; }
        if (now - changed >= 60_000 || now - started >= 300_000)
          throw new Error(`Načítání okolí bytu nepokračuje: ${current}`);
        await page.waitForTimeout(1000);
      }
      const checked = await page.evaluate(async ({ parking: p }) => {
        const g = window.game, { Vehicle } = await import('/src/vehicles/Vehicles.ts');
        const { PRICES } = await import('/src/vehicles/ownCar.ts');
        const tiles = await g.world.loadTileDataAround(p.x, p.z, 0), headings = [];
        for (const tile of tiles) for (let i = 0; i + 2 < tile.cars.length; i += 3)
          if (Math.round(tile.cars[i] * 10) === Math.round(p.x * 10) && Math.round(tile.cars[i + 1] * 10) === Math.round(p.z * 10)) headings.push(tile.cars[i + 2]);
        if (headings.length !== 1) throw Error('Chybí jednoznačné natočení stání');
        const y = g.collision.groundAt(p.x, p.z).y;
        return Object.keys(PRICES).map(body => {
          const v = new Vehicle(body === 'van' ? 'van' : 'car', p.x, p.z, headings[0], '#32658d', true, body);
          v.slot = [p.x, p.z].map(n => Math.round(n * 10)).join(',');
          const q = g.vehicles.freeVehicleSpawn(v, p.x, p.z, y);
          return { body, shift: Math.hypot(q.x - p.x, q.z - p.z) };
        });
      }, f);
      for (const { body, shift } of checked) assert.ok(shift < 0.001, `${f.id}: ${body} se posune o ${shift} m`);
    }
    await page.evaluate(() => {
      const g = window.game, f = g.flats.property, p = f.parking;
      g.vehicles.reserveSlot([p.x, p.z].map(n => Math.round(n * 10)).join(','));
      g.player.spawn(f.x, f.z); g.rig.target.copy(g.player.pos); g.rig.snap();
    });
    await page.waitForFunction(() => {
      const g = window.game, f = g.flats.property;
      return g.world.travelReady(f.x, f.z, 600) && g.world.lodPending === 0 && g.city.lamps.pending === 0;
    });
    // Na samostatném main zatím #390 chybí; při integračním běhu vyžaduj skutečný vůz.
    if (process.env.FLAT_CAR || await page.evaluate(() => !!window.game.ownCar)) {
      await page.evaluate(() => window.game.togglePhone(true));
      await button('ownCar').click();
      await page.locator('[data-a="ownBuy"][data-v="hatchback"]').click();
      await button('ownConfirm').click();
      const spot = await page.evaluate(async () => {
        const g = window.game, v = g.ownCar.vehicle, p = g.flats.property.parking;
        const tiles = await g.world.loadTileDataAround(p.x, p.z, 0);
        const slots = tiles.flatMap(t => { const a = []; for (let i = 0; i + 2 < t.cars.length; i += 3)
          if (Math.round(t.cars[i] * 10) === Math.round(p.x * 10) && Math.round(t.cars[i + 1] * 10) === Math.round(p.z * 10)) a.push(t.cars[i + 2]); return a; });
        if (slots.length !== 1) throw Error('Chybí jednoznačné natočení stání');
        v.heading = slots[0];
        g.togglePhone(false);
        g.vehicles.enter(v);
        v.pos.set(p.x, g.terrain.heightAt(p.x, p.z), p.z);
        g.vehicles.tryExit();
        return [p.x, p.z];
      });
      await page.reload(); await start();
      assert.deepEqual(await page.evaluate(() => {
        const g = window.game, car = g.ownCar.serialize();
        return [car.x, car.z, car.body, g.flats.serialize().tenure, g.vehicles.reservedSlot];
      }), [...spot, 'hatchback', 'owned', spot.map(n => Math.round(n * 10)).join(',')]);
      // Staré savy ukládaly pouze identitu bytu a souřadnice auta, nikoli rezervaci.
      await page.evaluate(() => {
        const g = window.game, v = g.ownCar.vehicle;
        v.pos.set(1187.3, g.terrain.heightAt(1187.3, 1535), 1535);
        v.heading = 2.0371265411376953;
        if (!g.save()) throw Error('Starý save se nepodařilo uložit');
      });
      assert.deepEqual(await page.evaluate(() => {
        const s = window.game.constructor.loadSave();
        return [s.flat.id, s.ownCar.x, s.ownCar.z, 'reservedSlot' in s.flat];
      }), ['vinohrady', 1187.3, 1535, false]);
      await page.reload(); await start();
      const restored = await page.evaluate(() => {
        const g = window.game, v = g.ownCar.vehicle, p = g.flats.property.parking;
        return { exists: !!v && g.vehicles.vehicles.includes(v), body: v?.carSpec.body,
          distance: v && Math.hypot(v.pos.x - 1187.3, v.pos.z - 1535),
          reserved: g.vehicles.reservedSlot, expected: [p.x, p.z].map(n => Math.round(n * 10)).join(',') };
      });
      assert.equal(restored.exists, true); assert.equal(restored.body, 'hatchback');
      assert.ok(restored.distance < 5, `Starý vůz zmizel od původního stání: ${restored.distance}`);
      assert.equal(restored.reserved, restored.expected);
    }
  }
  assert.deepEqual(errors, []);
  console.log('Bydlení: ověření dokončeno.');
} finally { await browser.close(); }
