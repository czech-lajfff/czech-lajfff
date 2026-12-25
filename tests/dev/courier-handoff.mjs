// Zkouší skutečné dveře z Places, výdejní čekání, termobatoh, zvonek i předání z ruky do ruky.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180000 });
  await clearWeather(page);

  const result = await page.evaluate(async ({ capture, sequence, baseline }) => {
    const g = window.game, c = g.roads.courier, frames = [];
    const frame = (name, x, y, z, focusX, focusZ, caption = '', animate = true) => {
      if (!sequence) return;
      g.camera.position.set(x, y, z); g.camera.lookAt(focusX, y - 0.4, focusZ); g.camera.updateMatrixWorld();
      if (animate) g.player.avatar.animate(0.2, 0); g.people.update(0.2, g.camera); const markerVisible = c.marker.visible; c.marker.visible = false; g.renderer.render(g.scene, g.camera); c.marker.visible = markerVisible;
      if (!caption) { frames.push({ name, data: g.renderer.domElement.toDataURL('image/png') }); return; }
      const canvas = document.createElement('canvas'); canvas.width = g.renderer.domElement.width; canvas.height = g.renderer.domElement.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(g.renderer.domElement, 0, 0); ctx.fillStyle = '#111'; ctx.fillRect(8, 8, 220, 32);
      ctx.fillStyle = '#fff'; ctx.font = '20px sans-serif'; ctx.fillText(caption, 16, 31); frames.push({ name, data: canvas.toDataURL('image/png') });
    };
    const sideFrame = (name, target) => {
      const p = g.player.pos, person = name.startsWith('pickup') ? c.pickupPositions?.[0] : c.customerSpot;
      const focus = person ?? target, dx = focus.x - p.x, dz = focus.z - p.z, d = Math.hypot(dx, dz) || 1;
      const fx = (p.x + focus.x) / 2, fz = (p.z + focus.z) / 2;
      let camera = null;
      for (const distance of [3, 2.4, 1.8]) {
        for (const side of [1, -1]) {
        const x = p.x - dz / d * distance * side, z = p.z + dx / d * distance * side;
        const length = Math.hypot(x - fx, z - fz);
          if (!g.collision.inside(x, z, p.y + 1.5) && g.collision.rayDistance(x, z, fx, fz, p.y + 1.1) >= length - 0.1) { camera = { x, z }; break; }
        }
        if (camera) break;
      }
      camera ??= { x: p.x - dz / d * 1.8, z: p.z + dx / d * 1.8 };
      frame(name, camera.x, p.y + 1.5, camera.z, fx, fz);
    };
    const { SHOP_LABEL, courierBikeInWalkingZone, courierBikeMayRide } = await import('/src/activities/courierLogic.ts');
    const check = (v, message) => { if (!v) throw Error(message); };
    g.player.spawn(0, 0);
    g.weather._seed = 1234567;
    c.makeOffers();
    const accessible = (p, radius) => !!g.collision.freeSpot(p.x, p.z, 0.45, radius);
    const offer = c.offers.find(o => !o.groceries && SHOP_LABEL[o.shop.kind]
      && accessible(o.shop, 4) && accessible(o.drop, 2.18));
    check(offer, 'Chybí nabídka jídla z reálného podniku');
    c.accept(offer);
    check(c.order, 'Nabídku nelze přijmout');

    const place = ({ x, z }, radius = 2.18) => {
      const spot = g.collision.freeSpot(x, z, 0.45, radius);
      if (!spot) throw Error('U vchodu chybí volné místo');
      if (Math.hypot(spot.x - x, spot.z - z) > radius + 0.01) throw Error('U vchodu je volné místo mimo dosah');
      const y = g.collision.groundAt(spot.x, spot.z, g.terrain.heightAt(spot.x, spot.z) + 1).y;
      g.player.spawn(spot.x, spot.z, 0, y);
    };
    const placeOutsideDoor = ({ x, z }) => {
      let spot = null;
      for (const r of [1.1, 1.4, 1.7, 2.0]) for (let i = 0; i < 16 && !spot; i++) {
        const a = i * Math.PI / 8;
        const p = g.collision.freeSpot(x + Math.cos(a) * r, z + Math.sin(a) * r, 0.45, 0.2);
        if (p && Math.hypot(p.x - x, p.z - z) >= 0.95 && Math.hypot(p.x - x, p.z - z) < 2.6) spot = p;
      }
      if (!spot) throw Error('Před vchodem chybí místo pro předání');
      const y = g.collision.groundAt(spot.x, spot.z, g.terrain.heightAt(spot.x, spot.z) + 1).y;
      g.player.spawn(spot.x, spot.z, Math.atan2(x - spot.x, z - spot.z), y);
    };
    place(c.order.shop, 4);
    g.missions.update(c.prepLeft + 0.02);
    const staffId = c.pickupCrew[0], slots = g.people.slots;
    if (staffId !== undefined) placeOutsideDoor({ x: slots.x[staffId], z: slots.z[staffId] });
    const interaction = () => {
      const actions = [], original = g.offerInteraction;
      try { g.offerInteraction = i => actions.push(i); g.missions.update(0.02); }
      finally { g.offerInteraction = original; }
      return actions.find(i => i.key === 'KeyE');
    };
    const pickup = interaction();
    check(baseline ? c.pickupCrew.length >= 2 : c.pickupCrew.length === 3, 'U výdeje chybí obsluha a dva čekající kurýři');
    const crewCount = c.pickupCrew.length;
    check(pickup && c.order.stage === 'pickup', 'U dveří výdeje chybí potvrzení převzetí');
    pickup.action();
    g.missions.update(0.02);
    g.missions.update(0.3);
    check(c.order.stage === 'pickup' && c.bag?.visible && c.pickupAnimation > 0,
      'Taška se nepředává z výdeje: ' + JSON.stringify({ stage: c.order?.stage, bag: c.bag?.visible, animation: c.pickupAnimation, prep: c.prepLeft, crew: c.pickupCrew.length, mode: g.player.mode, canTravel: g.canTravel }));
    if (sequence) {
      sideFrame('pickup-01', c.order.shop);
      for (let i = 2; i <= 8; i++) { g.missions.update(0.2); sideFrame(`pickup-${String(i).padStart(2, '0')}`, c.order.shop); }
    } else g.missions.update(0.55);
    check(c.order.stage === 'deliver' && c.backpack?.visible && !c.bag.visible, 'Taška se neuložila do batohu');

    const savedPlayer = { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z, heading: g.player.heading };
    const graph = g.roads.graph;
    const tried = new Set();
    let pedestrian = null, roadPoint = null, roadY = 0;
    for (let attempt = 0; attempt < 160; attempt++) {
      const candidate = graph.nearest(c.order.drop.x, c.order.drop.z, null, 1000,
        e => !tried.has(e) && !courierBikeMayRide(graph.className(e), graph.d.edges.flags[e] & 12));
      if (!candidate) break;
      tried.add(candidate.edge);
      const point = graph.pointAt(candidate.edge, candidate.s);
      const y = g.collision.groundAt(point.x, point.z, g.terrain.heightAt(point.x, point.z) + 1).y;
      const clear = Array.from({ length: 8 }, (_, i) => point.h + i * Math.PI / 4).every(angle => {
        const x = point.x + Math.sin(angle) * 5, z = point.z + Math.cos(angle) * 5;
        return !g.collision.inside(x, z, y + 1.5) && g.collision.rayDistance(x, z, point.x, point.z, y + 1.3) >= 4.9;
      });
      // na křižovatce může být nejblíž jiná ulice, kam se na kole smí
      if (clear && courierBikeInWalkingZone(graph, point.x, point.z)) { pedestrian = candidate; roadPoint = point; roadY = y; break; }
    }
    check(pedestrian && roadPoint, 'V okolí chybí pěší zóna s volným výhledem na kolo');
    g.player.spawn(roadPoint.x, roadPoint.z, roadPoint.h, roadY);
    if (sequence) {
      const p = g.player.pos;
      for (const [pose, speed] of [['stand', 0], ['run', 3]]) for (let i = 0; i < 3; i++) {
        g.player.avatar.animate(0.2, speed, pose === 'bike' ? 'bike' : 'ground');
        const angle = g.player.heading + [0, Math.PI / 2, Math.PI][i];
        frame(`backpack-${pose}-${i + 1}`, p.x + Math.sin(angle) * 2.5, p.y + 1.5, p.z + Math.cos(angle) * 2.5, p.x, p.z, '', false);
      }
    }
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const bike = new Vehicle('ebike', roadPoint.x, roadPoint.z, roadPoint.h, '#59656b', true);
    g.vehicles.addVehicle(bike);
    bike.pos.set(roadPoint.x, roadY, roadPoint.z);
    g.vehicles.current = bike;
    g.player.mode = 'vehicle';
    g.player.spawn(roadPoint.x, roadPoint.z, roadPoint.h, roadY);
    g.missions.update(0.02);
    check(baseline ? bike.courierPedestrianBlocked : bike.courierPedestrianSlow, 'Pěší zóna neomezila rychlost kurýra');
    bike.speed = 3;
    g.vehicles.update(0.02);
    if (baseline) check(bike.speed === 0, `Původní kolo zastavilo: ${bike.speed}`);
    else check(bike.speed > 0 && bike.speed < 3, `Kolo musí zpomalit plynule: ${bike.speed}`);
    if (sequence) for (let i = 1; i <= 4; i++) {
      g.vehicles.update(0.2);
      frame(`zone-${i}`, bike.pos.x + Math.cos(bike.heading) * 4, bike.pos.y + 1.5, bike.pos.z - Math.sin(bike.heading) * 4, bike.pos.x, bike.pos.z, `${(Math.abs(bike.speed) * 3.6).toFixed(1)} km/h`, false);
      if (i === 1) for (let k = 0; k < 3; k++) {
        const angle = bike.heading + [0, Math.PI / 2, Math.PI][k];
        frame(`backpack-bike-${k + 1}`, bike.pos.x + Math.sin(angle) * 3, bike.pos.y + 1.5, bike.pos.z + Math.cos(angle) * 3, bike.pos.x, bike.pos.z, '', false);
      }
    }
    g.vehicles.current = null;
    g.player.mode = 'foot';
    g.player.spawn(savedPlayer.x, savedPlayer.z, savedPlayer.heading, savedPlayer.y);
    g.missions.update(0.02);
    check(baseline ? !bike.courierPedestrianBlocked : !bike.courierPedestrianSlow, 'Omezení rychlosti nešlo uvolnit vystoupením');

    placeOutsideDoor(c.order.drop);
    const ring = interaction();
    check(ring && c.customer === null, 'Zákazník se ukazuje ještě před zazvoněním');
    ring.action();
    g.missions.update(0.02);
    g.missions.update(0.4);
    check(c.customer !== null, 'Po zazvonění se zákazník neobjevil u skutečných dveří');
    g.missions.update(0.4);
    const handoff = interaction();
    check(handoff && c.customer !== null, 'Po otevření dveří chybí předání');
    handoff.action();
    g.missions.update(0.45);
    check(c.bag.visible && c.backpack.visible, 'Taška není při předání vidět v ruce i na zádech');
    // ucho tašky (25,5 cm nad středem) je v kurýrově dlani, dokud ji zákazník nezačne přebírat
    const expected = g.player.avatar.carryPoint(g.camera.position.clone()); expected.y -= 0.255;
    check(c.bag.position.distanceTo(expected) < 0.02, 'Tašku nedrží dlaň kurýra za ucho');

    g.rig.update = () => {
      const dx = g.player.pos.x - c.order.drop.x, dz = g.player.pos.z - c.order.drop.z;
      const d = Math.hypot(dx, dz) || 1;
      const sideX = dz / d * 3.4, sideZ = -dx / d * 3.4;
      g.camera.position.set(g.player.pos.x + dx / d * 0.8 + sideX, g.player.pos.y + 1.45, g.player.pos.z + dz / d * 0.8 + sideZ);
      g.camera.lookAt((c.order.drop.x + g.player.pos.x) * 0.5, g.player.pos.y + 1.0, (c.order.drop.z + g.player.pos.z) * 0.5);
    };
    g.rig.update();
    if (capture) await g.waitSim(0.2);
    const renderer = g.renderer;
    const draw = () => { renderer.render(g.scene, g.camera); return [renderer.info.render.calls, renderer.info.render.triangles]; };
    const active = draw(), bag = c.bag.visible, pack = c.backpack.visible;
    c.bag.visible = false; c.backpack.visible = false;
    const without = draw();
    c.bag.visible = bag; c.backpack.visible = pack;
    check(active[0] - without[0] >= 1 && active[0] - without[0] <= 2 && active[1] - without[1] < 1200,
      'Předávka se nevykreslila v očekávaném rozpočtu');
    check(active[0] <= 150 && active[1] <= 400000, 'Překročen herní rozpočet kreslení');
    const proof = capture ? (draw(), renderer.domElement.toDataURL('image/png')) : null;
    const orderInfo = { shop: c.order.shop.label, drop: c.order.drop.label, x: c.order.drop.x, z: c.order.drop.z };
    if (sequence) for (let i = 1; i <= 8; i++) { sideFrame(`handoff-${String(i).padStart(2, '0')}`, orderInfo); if (i < 8) g.missions.update(0.2); }


    g.time.paused = true;
    g.missions.update = () => {};
    document.querySelectorAll('#hud,#minimap,.hud').forEach(e => { e.style.visibility = 'hidden'; });
    return { ...orderInfo, crew: crewCount, counts: active, without, proof, frames };
  }, { capture: !!process.env.COURIER_SHOT, sequence: !!process.env.COURIER_FRAMES_DIR, baseline: process.env.COURIER_BASELINE === '1' });
  if (process.env.COURIER_SHOT && result.proof) writeFileSync(process.env.COURIER_SHOT, Buffer.from(result.proof.split(',')[1], 'base64'));
  delete result.proof;
  if (process.env.COURIER_FRAMES_DIR) { mkdirSync(process.env.COURIER_FRAMES_DIR, { recursive: true }); for (const frame of result.frames) writeFileSync(join(process.env.COURIER_FRAMES_DIR, `${frame.name}.png`), Buffer.from(frame.data.split(',')[1], 'base64')); }
  delete result.frames;
  assert.deepEqual(errors, []);
  console.log('Kurýrská předávka u dveří:', result);
} finally {
  await browser.close();
}
