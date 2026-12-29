// Skutečný zápis při výstupu, obnova před ním a po něm. Zkracujeme pouze přejezd.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const start = async () => {
    await startGame(page, { buttonTimeout: 240000 * T });
    await page.waitForFunction(() => window.game.started && window.game.roads.graph, null, { timeout: 120000 * T });
    await setBlind(page, true);
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  };
  const load = async save => {
    // Odchod ze stránky může uložit ještě jednou. Před startem vrátíme právě zkoušený zápis.
    await page.evaluate(s => sessionStorage.setItem('test-taxi', JSON.stringify(s)), save);
    await page.reload();
    await start();
  };
  await page.addInitScript(() => {
    const s = sessionStorage.getItem('test-taxi');
    if (s) { localStorage.setItem('prague-life-save', s); sessionStorage.removeItem('test-taxi'); }
  });
  await page.goto(new URL('?quality=' + (process.env.TEST_QUALITY ?? 'low'), process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await start();
  await checkRenderer(page);
  for (const own of [false, true]) {
    const before = await page.evaluate(async own => {
      const g = window.game, vm = g.vehicles;
      g.taxi.duty.permitUntil = g.time.abs + 1e6;
      if (g.taxi.duty.shift) g.taxi.duty.end();
      let v;
      if (own) {
        const spot = vm.deliverySpot();
        if (!spot) throw Error('Chybí místo pro vlastní vůz');
        v = g.ownCar.load({ ...spot, body: 'sedan', ticket: false, taxi: true });
      } else v = vm.vehicles.filter(v => v.kind === 'taxi' && !v.occupied && !v.queueOnly)
        .sort((a, b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
      vm.enter(v);
      if (own) g.taxi.duty.start('own');
      await g.waitSim(0.5);
      const { x, z } = v.pos;
      g.taxi.accept({ pickup: { x, z }, stops: [{ x: x + 60, z, lm: { name: 'Most' } }], metres: 800, kind: 'hurry' }, v);
      for (let i = 0; i < 400 && !g.taxi.dest; i++) await g.waitSim(0.05);
      if (!g.taxi.dest) throw Error('Cestující nenastoupil');
      g.taxi.meter.sample(30, 320, 0);
      if (!g.save()) throw Error('Uložení selhalo');
      return JSON.parse(localStorage.getItem('prague-life-save'));
    }, own);
    const ride = before.jobs.taxiRide;
    assert.equal(ride.step, 1);
    assert.equal(ride.vehicle.own, own);
    before.jobs.taxi.shift.leftAt -= 86400;
    await load(before);
    const restored = await page.evaluate(() => {
      const g = window.game;
      return { ride: g.taxi.saveRide(), owned: g.vehicles.vehicles.filter(v => v.owned).length,
        same: g.vehicles.current === g.ownCar.car, target: g.maps.missionPoint?.label, money: g.economy.money };
    });
    assert.equal(restored.money, before.money);
    assert.equal(restored.same, own);
    assert.equal(restored.owned, Number(own));
    assert.equal(restored.target, 'Most');
    assert.deepEqual(restored.ride.seeds, ride.seeds);
    assert.equal(restored.ride.deadline, ride.deadline);
    assert.equal(restored.ride.agreed, ride.agreed);
    assert.ok(restored.ride.meter.charge >= ride.meter.charge && restored.ride.meter.charge < ride.meter.charge + 2);
    assert.ok(Math.abs(restored.ride.vehicle.y - ride.vehicle.y) < 0.3);
    if (!own) {
      await page.evaluate(() => {
        const g = window.game, v = g.vehicles.current;
        g.rig.update = () => {
          const co = Math.cos(v.heading), si = Math.sin(v.heading);
          g.camera.position.set(v.pos.x + co * 4 - si, v.pos.y + 1.65, v.pos.z - si * 4 - co);
          g.camera.lookAt(v.pos.x, v.pos.y + 0.85, v.pos.z);
        };
      });
      await fullShot(page, 'test-results/taxi-resume/passenger.jpg', true);
    }
    const after = await page.evaluate(() => {
      const g = window.game, v = g.vehicles.current, d = g.taxi.dest;
      v.pos.set(d.x, v.pos.y, d.z); v.speed = 0;
      g.missions.update(0.01);
      return JSON.parse(localStorage.getItem('prague-life-save'));
    });
    assert.ok(!after.jobs.taxiRide && !after.jobs.interrupted);
    assert.equal(after.jobs.stats.taxi.completed, before.jobs.stats.taxi.completed + 1);
    assert.equal(after.jobs.ratings.taxi.completed, (before.jobs.ratings.taxi?.completed ?? 0) + 1);
    assert.equal(after.jobs.taxi.shift.rides, 1);
    assert.ok(after.money > before.money);
    assert.equal(after.money - before.money, after.jobs.stats.taxi.earned - before.jobs.stats.taxi.earned);
    await load(after);
    const paid = await page.evaluate(() => {
      const g = window.game;
      return [g.economy.money, g.missions.taxiStats, g.missions.ratings.taxi, !!g.taxi.customer, !!g.missions.current];
    });
    assert.deepEqual(paid, [after.money, after.jobs.stats.taxi, after.jobs.ratings.taxi, false, false]);
    console.log(own ? 'Vlastní vůz' : 'Služební taxi', after.money - before.money, 'Kč, jedno hodnocení, jedna výplata');
    if (own) {
      // Uložení během nástupu se obnoví před nástupem, včetně zbývající nakládky.
      const family = structuredClone(before);
      const r = family.jobs.taxiRide;
      Object.assign(r, { kind: 'family', step: 0, loading: 3, seeds: [13, 14, 15],
        pickup: { x: r.vehicle.x + 60, z: r.vehicle.z },
        meter: { metres: 0, wait: 0, charge: 70, crash: false, rough: 0 } });
      delete r.deadline;
      await load(family);
      assert.deepEqual(await page.evaluate(() => {
        const g = window.game, t = g.taxi;
        return [g.missions.current?.step, t.saveRide()?.seeds, t.loading, t.luggage?.visible, !!t.dest];
      }), [0, r.seeds, 3, true, false]);
      Object.assign(r, { loading: 0, atStand: true, seated: [false, true, false] });
      await load(family);
      assert.deepEqual(await page.evaluate(() => {
        const t = window.game.taxi, s = t.saveRide();
        return [s?.seated, s?.atStand, t.placed, !!t.luggage?.visible, t.customer?.x];
      }), [r.seated, true, true, false, r.pickup.x]);

      // Zprava nastoupí první zákazník. Sedí vlevo, ostatní dál míří k pravým dveřím.
      const boardRight = first => {
        const g = window.game, t = g.taxi, v = g.vehicles.current;
        v.heading = 0; v.speed = 0;
        const { x, z } = v.pos;
        t.pickup = { x, z };
        if (first) Object.assign(t.customer, { x: x - 1.1, z: z - 0.6 });
        const child = t.party[1].p;
        Object.assign(child, { x: x - 4, z, target: null });
        t.update(0);
        const snapshot = t.saveRide();
        child.target = null;
        Object.assign(child, { x: x - 1.1, z: z - 0.6 });
        t.update(0);
        return [snapshot, t.saveRide().seated];
      };
      const [partial, boarded] = await page.evaluate(boardRight, true);
      assert.deepEqual(partial.seated, [true, true, false]);
      assert.equal(partial.boardingSide, -1);
      assert.deepEqual(boarded, [true, true, true]);
      Object.assign(r, { boardingSide: partial.boardingSide, seated: [true, false, false] });
      await load(family);
      assert.deepEqual((await page.evaluate(boardRight, false))[1], [true, false, true]);

      // Vlastní taxi v Letenském tunelu: onEnter volá automatické uložení uvnitř restoreBore.
      const tunnel = await page.evaluate(save => {
        const g = window.game, graph = g.roads.graph, id = 28273612;
        const [edge] = [...graph.d.tunnels].find(([, span]) => span.tube === id);
        const { x, z, h } = graph.pointAt(edge, graph.d.edges.len[edge] / 2);
        const { y } = g.vehicles.bores.find(b => b.id === id).contact(x, z, 0.35);
        Object.assign(save, { pos: [x, z], height: y, heading: h, tunnel: { id, vehicle: 'car' } });
        Object.assign(save.ownCar, { x, y, z, h, tunnelId: id });
        Object.assign(save.jobs.taxiRide.vehicle, { x, y, z, h });
        return save;
      }, before);
      await load(tunnel);
      // Čteme přímo slot, bez ručního zápisu či odchodu ze stránky.
      assert.deepEqual(await page.evaluate(() => {
        const g = window.game, slot = JSON.parse(localStorage.getItem('prague-life-save'));
        return [g.vehicles.current === g.ownCar.car, g.vehicles.current?.bore?.id,
          g.taxi.saveRide()?.seeds, slot.jobs.taxiRide?.seeds, slot.jobs.taxiRide?.step];
      }), [true, tunnel.tunnel.id, ride.seeds, ride.seeds, 1]);
      console.log('Rodina během nástupu a vlastní taxi v tunelu zachovány');
      delete before.ownCar;
      await load(before);
      assert.deepEqual(await page.evaluate(() => {
        const g = window.game;
        return [g.economy.money, !!g.missions.current, !!g.taxi.customer, !!g.ownCar.car];
      }), [before.money, false, false, false]);
    }
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
