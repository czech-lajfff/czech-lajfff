// OSM taxi stands: graph-derived legal parking slots, no teleport on join, N exit, smooth departure and refill.
import { startGame } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
const shotDir = process.env.G18_SHOT_DIR ?? 'test-results/taxi-stands';
mkdirSync(shotDir, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5190/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started);
  await giveTaxiPermit(page);
  await page.evaluate(async () => {
    const g = window.game;
    await g.roads.ready;
    g.time.setDate(2026, 12, 18);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.taxi.update(0);
  });
  await page.waitForFunction(() => window.game.taxi.stands.entries.every(s => s.layout?.slots.length));

  // Snímky všech pěti řad z výšky očí, pokaždé až po načtení okolních dlaždic.
  for (const id of ['franz-kafka', 'uhelny-trh', 'revolucni-truhlarska', 'masarykovo-nadrazi', 'kobyliske-namesti']) {
    await page.evaluate(async id => {
      const g = window.game, stand = g.taxi.stands.get(id), slot = stand.slots[0], h = slot.heading;
      const fx = Math.sin(h), fz = Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
      const cx = slot.x - fx * 14 - rx * 4, cz = slot.z - fz * 14 - rz * 4;
      g.player.spawn(cx, cz, h);
      const stopAt = performance.now() + 120000;
      while (g.world.missingAround(cx, cz).missing || g.world.lodPending || g.terrain.uploading) {
        if (performance.now() > stopAt) throw new Error(`Okolí stanoviště ${id} se nenačetlo.`);
        await g.waitSim(0.15);
      }
      g.rig.update = () => {
        const y = g.collision.groundAt(cx, cz).y;
        g.camera.position.set(cx, y + 1.65, cz);
        g.camera.lookAt(slot.x, g.collision.groundAt(slot.x, slot.z).y + 0.9, slot.z);
      };
      await g.waitSim(0.8);
    }, id);
    await page.screenshot({ path: `${shotDir}/taxi-${id}.png` });
  }

  const initial = await page.evaluate(() => {
    const g = window.game;
    return {
      stands: g.taxi.stands.entries.map(s => ({ id: s.data.id, slots: s.slots.length, queueCars: s.queueCars.length, positions: s.slots.map(p => [p.x, p.z]) })),
      signs: g.taxi.stands.stats.drawn,
      sharedMesh: !!g.scene.getObjectByName('street-furniture'),
      privateSigns: !!g.scene.getObjectByName('taxi-stand-signs') || !!g.scene.getObjectByName('taxi-stand-sign-text'),
    };
  });
  assert.equal(initial.stands.length, 5);
  assert.ok(initial.stands.every(s => s.slots > 0), 'Každé z pěti stanovišť musí mít bezpečné místo.');
  assert.ok(initial.signs >= 1, 'Značky se kreslí jako zdroj společné geometrie mobiliáře.');
  assert.equal(initial.privateSigns, false, 'Značky taxi nesmějí vytvářet vlastní draw cally.');
  assert.equal(initial.sharedMesh, true);

  // Vůz nezařazujeme teleportačně: mimo vyznačené místo se nepřesune ani po zastavení.
  await page.evaluate(() => {
    const g = window.game, stand = g.taxi.stands.get('franz-kafka'), slot = stand.slots[0];
    const car = stand.playerTaxi;
    if (!car) throw new Error('Na stanovišti Franze Kafky není volné taxi.');
    g.vehicles.moveTaxiQueueVehicle(car, slot.x - Math.sin(slot.heading) * 2.5, slot.z - Math.cos(slot.heading) * 2.5, slot.heading);
    g.player.spawn(car.pos.x, car.pos.z, car.heading);
    g.vehicles.enter(car);
    g.taxi.update(0.1);
  });
  const approach = await page.evaluate(() => ({
    queued: !!window.game.taxi.queueStatus,
    marked: window.game.taxi.queueMarker.visible,
    position: [window.game.vehicles.current.pos.x, window.game.vehicles.current.pos.z],
  }));
  assert.equal(approach.queued, false);
  assert.equal(approach.marked, true);
  await page.evaluate(() => {
    const g = window.game, stand = g.taxi.stands.get('franz-kafka'), slot = stand.slots[0], car = g.vehicles.current;
    const before = car.pos.clone();
    g.taxi.update(0.1);
    if (car.pos.distanceTo(before) > 0.01) throw new Error('Pokus o zařazení vůz přenesl.');
    // Test simuluje skutečné dojetí do zobrazeného místa, nikoli přesun provedený taxi systémem.
    g.vehicles.moveTaxiQueueVehicle(car, slot.x, slot.z, slot.heading);
    g.taxi.update(0.6);
  });
  await page.waitForFunction(() => window.game.taxi.queueStatus);
  const day = await page.evaluate(() => ({ ...window.game.taxi.queueStatus, position: window.game.taxi.queueStatus.position }));
  assert.equal(day.standId, 'franz-kafka');
  assert.equal(day.position, 0, 'Franzovo náměstí nemá kvůli přechodům místo pro další vůz před hráčem.');
  assert.match(day.text, /stanoviště|Stanoviště/);

  // N musí frontu opustit a vůz se u téže stojícího stanoviště hned znovu nezařadí.
  await page.keyboard.press('KeyN');
  await page.waitForFunction(() => !window.game.taxi.queueStatus);
  await page.evaluate(() => window.game.taxi.update(0.1));
  assert.equal(await page.evaluate(() => !!window.game.taxi.queueStatus), false);

  // Odjíždějící taxi skutečně popojede, nezmizí před očima a po odjezdu se prázdné místo doplní mimo dohled.
  const refill = await page.evaluate(() => {
    const g = window.game, stand = g.taxi.stands.get('masarykovo-nadrazi');
    const startCount = stand.queueCars.length, departing = stand.queueCars[0], start = departing.pos.clone();
    const camera = { x: stand.x, y: g.collision.groundAt(stand.x, stand.z).y + 1.65, z: stand.z };
    const target = g.taxi.stands.advance(stand);
    if (!target) throw new Error('Na Masarykově nádraží chybí místo pro posun fronty.');
    g.taxi.stands.update(0.2, 13, camera);
    const moved = departing.pos.distanceTo(start);
    const stillVisible = g.vehicles.vehicles.includes(departing);
    // Pryč z dohledu, kde je doplňování bezpečné; velký krok odpovídá čekání mimo okolí.
    g.taxi.stands.update(1000, 13, { x: camera.x + 1200, y: camera.y, z: camera.z + 1200 });
    return { startCount, endCount: stand.queueCars.length, moved, stillVisible, removed: !g.vehicles.vehicles.includes(departing) };
  });
  assert.ok(refill.moved > 0.1, 'Přední taxi se má plynule rozjet.');
  assert.equal(refill.stillVisible, true, 'Odjíždějící taxi nesmí zmizet, dokud je u hráče.');
  assert.equal(refill.removed, true, 'Po odjezdu mimo dohled se taxi odstraní.');
  assert.ok(refill.endCount > refill.startCount - 1, 'Fronta se po odjezdu mimo dohled doplní podle poptávky.');

  assert.deepEqual(errors, []);
  console.log('Taxi rank:', { initial, day: { position: day.position, seconds: day.seconds }, refill });
} finally {
  await browser.close();
}
