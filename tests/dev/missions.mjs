import { startGame } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import { courierRun } from './lib/courier-run.mjs';
// Přerušení výjezdu při skutečném přepnutí venkovní scény na tunel metra.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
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
  await giveTaxiPermit(page);
  await page.evaluate(async () => {
    const g = window.game;
    await g.roads.ready;
    // Po 14 sekundách se běžná energie skryje. I na pomalém stroji ověřujeme celý panel.
    g.setSettings({ ...g.settings, hudFull: true });
    g.maps.waypoint = { x: 120, z: 120, label: 'test' };
    const taxi = g.vehicles.vehicles.filter(v => v.kind === 'taxi' && !v.queueOnly).sort((a,b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
    if (g.taxi.stands) {
      const edge = g.roads.graph.nearest(taxi.pos.x + 120, taxi.pos.z, 'car', 300);
      if (!edge) throw Error('Chybí volná silnice pro taxi mimo stanoviště.');
      taxi.pos.set(edge.x, g.collision.groundAt(edge.x, edge.z, 1e9).y, edge.z);
      taxi.model.root.position.copy(taxi.pos);
    }
    g.time.setDate(2026, 12, 10);
    g.time.seconds = 12 * 3600;
    g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    // Stejná objednávka pro snímek starého i nového HUD; při ostré hře bod vybírá síť ulic.
    g.vehicles.randomRoadPoint = () => ({ x: taxi.pos.x + 120, z: taxi.pos.z });
    // První los určí jízdu s jediným cílem pro kontrolu kroku 1/2.
    const rnd = g.taxi.rnd;
    g.taxi.rnd = () => { g.taxi.rnd = rnd; return 0.25; };
    g.vehicles.enter(taxi);
    g.rig.pitch = 0.3;
    g.rig.snap();
  });
  if (!process.env.MISSION_BASELINE) {
    await page.waitForFunction(() => window.game.taxi.offer, null, { timeout: 90_000 });
    await page.keyboard.press('KeyE');
    const wave = await page.evaluate(async () => (await import('/src/people/rig.ts')).STATE.WAVE);
    await page.waitForFunction(state => window.game.taxi.customer?.state === state, wave);
  }
  await page.waitForFunction(() => window.game.taxi.customer && document.querySelector('#hud-mission').textContent.includes('120'));
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
  }, null, { timeout: 120000 });
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  {
    const counts = await page.evaluate(() => {
      const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.info.reset();
      r.render(g.scene, g.camera);
      const { calls, triangles } = r.info.render;
      r.shadowMap.autoUpdate = auto;
      return { calls, triangles };
    });
    console.log('Pohled z taxi bez stínového průchodu:', counts);
    mkdirSync('test-results/missions', { recursive: true });
    await page.screenshot({ path: 'test-results/missions/' + (process.env.MISSION_SHOT ?? 'po') + '.jpg',
      clip: { x: 880, y: 0, width: 400, height: 164 } });
  }
  if (process.env.MISSION_BASELINE) {
    assert.deepEqual(errors, []);
  } else {
    assert.equal(await page.evaluate(() => window.game.missions.current.kind), 'taxi');
    assert.equal(await page.locator('#hud-mission strong').innerText(), 'Taxi');
    assert.match(await page.locator('#hud-mission div').innerText(), /Krok 1\/2/);
    assert.ok(await page.locator('#hud-mission progress').isHidden());
    // Taxi samo nemá držený krok. Ověř i vykreslení a úklid ukazatele na témže HUD.
    assert.deepEqual(await page.evaluate(() => {
      const g = window.game, panel = g.missions.panel();
      g.hud.setOrder({ ...panel, hold: 50 });
      const bar = document.querySelector('#hud-mission progress');
      const reading = [bar.hidden, bar.value, bar.max, bar.getAttribute('aria-label')];
      g.hud.setOrder(panel);
      return reading;
    }), [false, 50, 100, 'Podrž E: 50 %']);
    assert.ok(await page.getByRole('meter', { name: 'Energie' }).isVisible());
    const saved = await page.evaluate(() => {
      const g = window.game;
      g.save();
      return JSON.parse(localStorage.getItem('prague-life-save'));
    });
    assert.equal(saved.jobs.interrupted.kind, 'taxi');
    assert.equal(saved.jobs.taxiRide.step, 0);
    // Starší pozice obsahovala jen stopu přerušení.
    delete saved.jobs.taxiRide;
    await page.evaluate(() => {
      const g = window.game;
      // Voláme stejný vstup jako nabídka metra, bez vystoupení, které by samo ukončilo taxi.
      const [a, b] = g.transit.metroStations;
      g.metro.start(a, b, { minutes: 1, stops: [b.name] });
    });
    await page.waitForFunction(() => {
      const g = window.game;
      return g.metro.scene && !g.missions.current && !g.taxi.customer && !g.taxi.marker.visible && g.maps.waypoint?.label === 'test';
    });
    // Načtení snímku po přerušení: žádné obnovování pasažéra ani druhá výplata.
    await page.addInitScript(s => {
      if (sessionStorage.getItem('taxi-restored')) return;
      sessionStorage.setItem('taxi-restored', '1');
      localStorage.setItem('prague-life-save', JSON.stringify(s));
    }, saved);
    await page.reload();
    await startGame(page, { buttonTimeout: 240000 });
    await page.waitForFunction(() => window.game.started);
    assert.deepEqual(await page.evaluate(() => {
      const g = window.game;
      return [g.player.mode, g.missions.current, g.maps.missionPoint, g.economy.money];
    }), ['foot', null, null, saved.money]);
    await page.addInitScript(() => {
      window.emptyTaxiShift = false;
      new MutationObserver(list => {
        for (const m of list) for (const n of m.addedNodes)
          if (/Směna skončila.*0\s+h 0\s+min/.test(n.textContent ?? '')) window.emptyTaxiShift = true;
      }).observe(document, { childList: true, subtree: true });
    });
    const reloadCourier = async () => {
      await page.reload();
      await startGame(page, { buttonTimeout: 240000 });
      await page.waitForFunction(() => window.game?.started && window.game.roads.courier.order);
      await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
      assert.equal(await page.evaluate(() => window.emptyTaxiShift), false);
    };
    const pickup = await page.evaluate(courierRun, { checkpoint: 'pickup', own: true });
    assert.ok(pickup.remaining >= 2 && pickup.remaining <= 3);
    await reloadCourier();
    await page.screenshot({ path: 'test-results/missions/kuryr-auto.png' });
    const first = await page.evaluate(courierRun, { checkpoint: 'first', ...pickup });
    assert.equal(first.remaining, pickup.remaining - 1);
    await reloadCourier();
    assert.equal(await page.evaluate(() => window.game.save()), true);
    await reloadCourier();
    const courier = await page.evaluate(courierRun, { checkpoint: 'finish', ...first });
    assert.equal(courier.count, first.remaining);
    assert.equal(courier.reward, courier.expected);
    assert.deepEqual([courier.deliveries, courier.active, courier.goal], [courier.count, false, null]);
    assert.deepEqual(errors, []);
    console.log('Metro přerušilo uloženou misi, uvolnilo zákazníka a obnovilo osobní cíl.');
  }
} finally { await b.close(); }
