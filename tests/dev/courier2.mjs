// Skutečný svět, graf, telefon, vozidla a interakce; přesuny a kroky předání jsou deterministické.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1000, height: 640 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180000 });
  await clearWeather(page);
  if (process.env.COURIER_SHOT) {
    const shot = await page.evaluate(async () => {
      const g = window.game, c = g.roads.courier;
      g.player.spawn(0, 0);
      const door = [...g.places.doors].find(d => !d.landmark && g.collision.freeSpot(d.x, d.z, 0.45, 2.18));
      if (!door) throw Error('Chybí dostupné skutečné dveře');
      const d = { x: door.x, z: door.z, kind: 'restaurant', label: 'Restaurace' };
      const spot = g.collision.freeSpot(d.x, d.z, 0.45, 2.18);
      const dx = spot.x - d.x, dz = spot.z - d.z, y = g.collision.groundAt(spot.x, spot.z, g.terrain.heightAt(spot.x, spot.z) + 1).y;
      g.player.spawn(spot.x, spot.z, Math.atan2(-dx, -dz), y);
      c.accept({ id: 1, shop: d, drop: d, extra: [], groceries: false, basket: false });
      g.missions.update(c.prepLeft + 0.02);
      c.collect(); // obrazová kontrola začíná po naložení; běžný E průchod ověřuje courier-handoff.mjs.
      c.doorbellPressed = true;
      g.missions.update(0.02);
      g.missions.update(0.4);
      g.missions.update(0.4);
      c.handing = 0.001;
      g.missions.update(0.45);
      g.time.seconds = 12 * 3600;
      g.time.paused = true;
      g.rig.update = () => {
        const vx = g.player.pos.x - d.x, vz = g.player.pos.z - d.z, l = Math.hypot(vx, vz) || 1;
        g.camera.position.set(g.player.pos.x + vx / l * 3 + vz / l * 1.7, y + 1.7, g.player.pos.z + vz / l * 3 - vx / l * 1.7);
        g.camera.lookAt((d.x + g.player.pos.x) * 0.5, y + 1, (d.z + g.player.pos.z) * 0.5);
      };
      document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => (e.style.visibility = 'hidden'));
      g.missions.update = () => {};
      g.rig.update();
      return { x: d.x, z: d.z };
    });
    await page.waitForFunction(() => {
      const w = game.world, p = game.player.pos;
      return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 600) && !w.lodPending && !w.pendingApply;
    }, null, { timeout: 120000 });
    const counts = await page.evaluate(() => {
      const g = game, r = g.renderer, bag = g.roads.courier.bag, backpack = g.roads.courier.backpack;
      const draw = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
      const auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      try {
        const active = draw();
        if (!bag?.visible || !backpack?.visible) return { active };
        bag.visible = false;
        backpack.visible = false;
        try { return { active, withoutBag: draw() }; }
        finally { bag.visible = true; backpack.visible = true; }
      } finally { r.shadowMap.autoUpdate = auto; }
    });
    if (counts.withoutBag) {
      assert.deepEqual(counts.active.map((n, i) => n - counts.withoutBag[i]), [2, 144]);
      assert.ok(counts.active[0] <= 105 && counts.active[1] <= 380000);
    }
    console.log('Pevná kamera u dveří:', shot, counts);
    await page.screenshot({ path: process.env.COURIER_SHOT });
  } else {
    const result = await page.evaluate(async () => {
      const g = window.game,
        c = g.roads.courier,
        vm = g.vehicles;
      const { SAVE_VERSION } = await import('/src/save/Save.ts');
      const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
      const check = (v, msg) => {
        if (!v) throw Error(msg);
      };
      const move = (p, dx = 0) => {
        const { x, z } = p,
          y = g.collision.groundAt(x + dx, z).y;
        g.player.pos.set(x + dx, y, z);
        if (vm.current) {
          vm.current.pos.copy(g.player.pos);
          vm.current.speed = 0;
        }
      };
      const interact = () => {
        const next = () => {
          const actions = [];
          const original = g.offerInteraction;
          try {
            g.offerInteraction = (i) => actions.push(i);
            g.missions.update(0.02);
          } finally {
            g.offerInteraction = original;
          }
          return actions.find((i) => i.key === 'KeyE')?.action;
        };
        // předávka chce odstup 0,6–1,4 m od výdejního pracovníka i zákazníka
        const face = (spot) => { if (spot && !vm.current) move({ x: spot.x, z: spot.z }, 1); };
        if (c.order?.stage === 'pickup') { next(); face(c.pickupPositions[0]); }
        let action = next();
        if (c.order?.stage === 'deliver' && c.customer === null && (!c.order.groceries || c.carrying)) {
          if (!action) return action;
          action();
          g.missions.update(0.02);
          g.missions.update(0.82);
          face(c.customerSpot);
          action = next();
        }
        return action;
      };
      const app = g.phone.extraApps.find((a) => a.id === 'courier');
      let stops = 0;
      for (const groceries of [false, true]) {
        g.player.spawn(0, 0);
        const kind = groceries ? 'van' : 'ebike';
        const vehicle = new Vehicle(kind, 0, 0, 0, '#aaa', true);
        const emptyPayloadKg = vehicle.payloadKg;
        vm.addVehicle(vehicle);
        vm.enter(vehicle);
        c.makeOffers();
        const offer = c.offers[0];
        check(offer?.groceries === groceries, 'chybí nabídka ' + kind);
        if (groceries) {
          c.accept(offer);
          check(!c.order, 'dodávka před povýšením');
          const { recordRating } = await import('/src/missions/rating.ts');
          for (let i = 0; i < 15; i++) recordRating(g.missions.ratings, 'courier', { stars: 4, pay: 10, tip: 0 });
          check(g.roads.graph.nearest(offer.shop.x, offer.shop.z, 'car', 30), 'nepřístupný výdej');
          for (const d of [offer.drop, ...offer.extra]) check(g.roads.graph.nearest(d.x, d.z, 'car', 35), 'nelze zaparkovat u cíle');
        }
        app.act('ap:courier:accept', String(offer.id));
        move(c.order.shop);
        g.missions.update(0.02);
        check(c.order.stage === 'pickup' && c.prepLeft > 0, 'předčasná nakládka');
        const mission = g.missions.current.id;
        check(g.maps.missionPoint === c.order.wp && g.missions.current.step === 0, 'služební cíl výdeje');
        g.missions.update(c.prepLeft + 0.02);
        if (!groceries) {
          check(!interact(), 'nelze převzít jídlo z vozidla');
          vm.tryExit();
          move(c.order.shop);
          const pickup = interact();
          check(pickup, 'chybí převzetí jídla');
          pickup();
          g.missions.update(0.02);
          g.missions.update(0.82);
        }
        check(g.missions.current.id === mission && g.missions.current.step === 1, 'navazující krok doručení');
        check(!groceries || vehicle.payloadKg > emptyPayloadKg, 'grocery cargo increases vehicle payload');
        const first = c.order.id,
          other = c.pending[0].id;
        const clock = g.missions.current.clock;
        app.act('ap:courier:next', String(other));
        check(c.order.id === other && other !== first && g.missions.current.clock === clock
          && g.maps.missionPoint === c.order.wp, 'změna pořadí bez resetu času');
        g.missions.cancel('courier:0');
        check(g.missions.current.id === mission, 'cizí ID nezruší dávku');
        while (c.order) {
          const o = c.order,
            before = c.stats.deliveries,
            balance = g.economy.money;
          if (!vm.current) vm.enter(vehicle);
          move(o.drop, groceries ? 40 : 1);
          check(!interact(), 'nelze předat z vozidla');
          vm.tryExit();
          if (groceries) {
            move(vehicle.pos);
            check(!interact(), 'dodávka daleko');
            vehicle.pos.set(o.drop.x + 9, g.collision.groundAt(o.drop.x + 9, o.drop.z).y, o.drop.z);
          }
          if (groceries) {
            // před domluveným oknem zákazník není doma, tašku nejde ani vyložit
            check(o.window && o.window.to - o.window.from === 1800, 'chybí okno doručení');
            o.window.from = g.time.abs + 60;
            move(vehicle.pos);
            check(!interact(), 'vykládka před oknem');
            o.window.from = g.time.abs - 60;
          }
          for (let i = 0, total = o.bags; i < total; i++) {
            if (groceries) {
              move(o.drop);
              check(!interact(), 'bez nákupu');
              move(vehicle.pos);
              const take = interact();
              check(take, 'chybí taška');
              take();
            }
            move(o.drop, 1);
            const give = interact();
            check(give && c.customer !== null, 'chybí předání');
            give();
            g.missions.update(0.4);
            check(c.stats.deliveries === before, 'předčasná výplata');
            g.missions.update(0.9);
            if (i === total - 1) g.missions.update(1); // zákazník si poslední tašku odnáší dovnitř
          }
          check(c.stats.deliveries === before + 1 && c.stats.last.reward > 0, 'vyúčtování');
          g.missions.update(0);
          check(g.economy.money === balance + c.stats.last.reward, 'výplata přesně jednou');
          stops++;
        }
        check(vehicle.payloadKg === emptyPayloadKg, 'delivered van returns to its previous payload');
        check(c.customer === null && !c.bag.visible && !g.missions.current && !g.maps.missionPoint,
          'neuklizený zákazník, taška, mise či cíl');
        // Druhá dávka skončí přechodem scény, bez výplaty nebo úniku stavu nákladu.
        if (groceries) vm.enter(vehicle);
        c.accept(offer);
        move(c.order.shop);
        g.missions.update(c.prepLeft + 0.02);
        if (!groceries) {
          interact()();
          g.missions.update(.02);
          g.missions.update(.82);
        }
        const wallet = g.economy.money, personal = { x: 120, z: 120, label: 'osobní' };
        g.maps.waypoint = personal;
        g.save();
        const saved = JSON.parse(localStorage.getItem('prague-life-save'));
        const run = saved.jobs.courierRun;
        check(saved.v === SAVE_VERSION && !saved.jobs.interrupted && run?.loaded && run.done === 0 && run.stops.length === 1 + c.pending.length
          && (!groceries || run.vehicle.kind === 'van'), 'uložená dávka');
        const before = JSON.stringify([c.order, ...c.pending].map(o => [o.drop.x, o.drop.label, o.bags, o.base, o.window?.from]));
        g.missions.interrupt();
        check(!c.order && c.customer === null && !c.bag.visible && vehicle.payloadKg === emptyPayloadKg
          && g.economy.money === wallet && g.maps.waypoint === personal, 'přerušení bez výplaty');
        if (vm.current) vm.tryExit();
        // načtení: stejné zastávky, okna i náklad, vozidlo stojí tam, kde bylo
        const cars = vm.vehicles.length;
        g.missions.loadResumable(saved.jobs);
        const after = [c.order, ...c.pending];
        check(g.missions.current?.step === 1 && after.length === run.stops.length, 'obnovená dávka');
        const old = JSON.parse(before);
        check(after.every((o, i) => o.drop.x === old[i][0] && o.drop.label === old[i][1] && o.bags === old[i][2] && o.base === old[i][3]
          && (!o.window || Math.abs(o.window.from - old[i][4]) < 30)), 'obnovené zastávky');
        check(vm.vehicles.length === cars + (run.vehicle ? 1 : 0) && (!groceries || c.van?.payloadKg > 0), 'obnovené vozidlo a náklad');
        g.missions.update(0.02);
        check(c.order && g.maps.missionPoint === c.order.wp, 'dávka po načtení běží dál');
        g.missions.interrupt();
        check(!c.order && g.economy.money === wallet, 'zrušení obnovené dávky');
      }
      return stops;
    });
    assert.ok(result >= 4);
    console.log('Doručeno a jednotlivě vyúčtováno:', result);

    // skutečné znovunačtení stránky: dávka, škoda z jízdy i peníze zůstanou a pokračuje se u stejných dveří
    const state = () => {
      const g = window.game, c = g.roads.courier, { impacts, vehicleDamage, propertyDamage, step } = g.missions.current;
      return { stops: [c.order, ...c.pending].map(o => [Math.round(o.drop.x), Math.round(o.drop.z), o.bags, o.base]), stage: c.order.stage, impacts, vehicleDamage, propertyDamage, step, money: g.economy.money };
    };
    await page.evaluate(async () => {
      const g = window.game, c = g.roads.courier, vm = g.vehicles, { Vehicle } = await import('/src/vehicles/Vehicles.ts');
      g.player.spawn(0, 0);
      const bike = new Vehicle('ebike', 0, 0, 0, '#aaa', true);
      vm.addVehicle(bike); vm.enter(bike);
      c.makeOffers();
      c.accept(c.offers.find(o => !o.groceries));
      g.missions.update(0.02);
      vm.impact(bike, 8, 1);
      g.missions.update(0.02);
      if (!(g.missions.current.impacts > 0)) throw Error('náraz se do dávky nezapsal');
      vm.tryExit();
      if (!g.save()) throw Error('uložení selhalo');
    });
    const left = await page.evaluate(state);
    await page.reload();
    await startGame(page, { buttonTimeout: 180000 });
    await page.waitForFunction(() => window.game?.roads.courier.order && window.game.missions.current, null, { timeout: 60000 });
    assert.deepEqual(await page.evaluate(state), left);
    console.log('Po znovunačtení stránky pokračuje stejná dávka i se škodou:', JSON.stringify(left));
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
