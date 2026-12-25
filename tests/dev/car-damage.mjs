// Visual collision regression: one occupied player car and one traffic car, before/after a severe front impact.
// Run with PW_GL=mesa under Xvfb; --out=DIR stores the comparison frames outside the repository.
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, soft } from '../lib/browser.mjs';

const out = process.argv.find((arg) => arg.startsWith('--out='))?.slice(6) ?? 'test-results/car-damage';
mkdirSync(out, { recursive: true });
const T = soft ? 4 : 1;
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page);
  await waitGameProgress(page, { timeout: 180000 * T });

  const prepared = await page.evaluate(async () => {
    const g = window.game;
    g.time.setDate(2026, 12, 18); g.time.seconds = 12 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.hud.notify = () => {};
    const car = g.vehicles.vehicles.find((v) => v.kind === 'taxi' && v.carSpec);
    if (!car) throw new Error('No preloaded car is available for the test.');
    const p = g.player.pos;
    car.pos.set(p.x + 5, g.collision.groundAt(p.x + 5, p.z).y, p.z);
    car.heading = 0;
    car.speed = 0;
    g.vehicles.enter(car);
    g.__cameraUpdate = g.rig.update.bind(g.rig);
    g.__externalCamera = () => {
      g.camera.position.set(car.pos.x + 3.2, car.pos.y + 2.1, car.pos.z + 4.5);
      g.camera.lookAt(car.pos.x, car.pos.y + 0.68, car.pos.z);
    };
    g.rig.update = g.__externalCamera;
    const trafficCar = g.roads.traffic.cars[0];
    if (!trafficCar) throw new Error('Traffic has no spawned car to exercise its render batch.');
    trafficCar.x = car.pos.x + 7; trafficCar.y = car.pos.y; trafficCar.z = car.pos.z; trafficCar.h = 0; trafficCar.v = 0;
    g.__damageTrafficCar = trafficCar;
    const traffic = g.roads.traffic;
    traffic.update = () => traffic.view.writeCars([trafficCar], g.camera.position.x, g.camera.position.z, 1, g.time.abs, g.camera.position.y);
    document.querySelectorAll('#hud, #minimap, .hud').forEach((el) => { el.style.visibility = 'hidden'; });
    return { playerCar: car.kind, trafficCount: g.roads.traffic.cars.length };
  });
  await page.waitForTimeout(800 * T);
  await page.screenshot({ path: `${out}/poskozena-auta-pred.png` });
  const baseline = await page.evaluate(() => window.game.renderer.info.render.calls);

  const after = await page.evaluate(async () => {
    const g = window.game, car = g.vehicles.current;
    g.vehicles.impact(car, 14, 0.5, 0, 1);
    car.speed = 0;
    g.player.setVisible(true);
    g.player.avatar.root.visible = true;
    const trafficCar = g.__damageTrafficCar;
    const t = g.roads.traffic;
    trafficCar.v = 0;
    g.vehicles.damageTrafficCar(trafficCar, 14, 0, 1);
    await g.waitSim(0.1);
    return {
      playerStrength: car.damage.strength,
      playerBroken: car.damage.brokenMask,
      playerHazards: car.damage.hazards,
      trafficStrength: trafficCar.damage.strength,
      trafficHazards: trafficCar.damage.hazards,
      debris: g.vehicles.damageDebris.clusters,
      batchCars: t.view.cars.count,
      calls: g.renderer.info.render.calls,
      triangles: g.renderer.info.render.triangles,
    };
  });
  await page.waitForTimeout(300 * T);
  await page.screenshot({ path: `${out}/poskozena-auta-po.png` });
  const driver = await page.evaluate(() => {
    const g = window.game, car = g.vehicles.current;
    g.rig.update = g.__cameraUpdate;
    g.rig.firstPerson = true; g.rig.firstPersonSeat = true;
    g.rig.firstPersonOffset.set(...car.carSpec.cockpit.camera);
    g.rig.firstPersonHeading = car.heading; g.rig.follow = false;
    g.rig.yaw = car.heading; g.rig.pitch = 0.05;
    car.cockpit.visible = true;
    g.player.setVisible(true);
    g.player.avatar.root.visible = true; g.player.avatar.firstPerson = true;
    const glass = car.model.root.getObjectByName('car-glass')?.geometry.attributes.aWindow;
    return { brokenMask: car.damage.brokenMask, windshield: glass ? Array.from(glass.array).filter((kind) => kind === 1).length : 0 };
  });
  await page.waitForTimeout(300 * T);
  await page.screenshot({ path: `${out}/poskozena-auta-ridic.png` });
  assert.ok(driver.brokenMask & 3, 'A front impact did not mark either front window as broken.');
  assert.ok(driver.windshield > 0, 'The driver view has no separate windscreen geometry.');
  await page.evaluate(() => {
    const g = window.game;
    g.rig.firstPerson = false; g.rig.firstPersonSeat = false;
    g.player.avatar.firstPerson = false; g.player.avatar.root.visible = false;
    g.rig.update = g.__externalCamera;
  });
  // Skutečný náraz čelem do zdi: promáčknout se musí příď, ne záď.
  const wallPlan = await page.evaluate(async () => {
    const g = window.game, car = g.vehicles.current;
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { x, y, z } = car.pos;
    const wallZ = z + 15;
    const { createCarDamage } = await import('/src/vehicles/carDamage.ts');
    Object.assign(car.damage, createCarDamage());
    car.model.setDamage?.(car.damage);
    g.collision.addSegs('dev:car-damage-wall', [{
      ax: x - 1.6, az: wallZ, bx: x + 1.6, bz: wallZ, base: y - 0.2, top: y + 2.4, id: -190,
    }]);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 0.12),
      new THREE.MeshStandardMaterial({ color: '#b04d3c', roughness: 0.85 }));
    wall.position.set(x, y + 1.2, wallZ + 0.06);
    g.scene.add(wall);
    car.heading = 0;
    car.speed = 18;
    g.player.setVisible(true);
    g.rig.update = () => {
      g.camera.position.set(car.pos.x + 5.3, car.pos.y + 1.8, car.pos.z + 3.2);
      g.camera.lookAt(car.pos.x, car.pos.y + 0.72, car.pos.z + 1);
    };
    return { x, z, wallZ };
  });
  console.log('rozjezd k nárazu:', JSON.stringify(wallPlan));
  const wallFrames = [];
  for (let frame = 0; frame < 8; frame++) {
    const strength = await page.evaluate(async (elapsed) => {
      const g = window.game;
      await g.waitSim(elapsed);
      return g.vehicles.current.damage.strength;
    }, frame ? 0.2 : 0.02);
    wallFrames.push(strength);
    await page.screenshot({ path: `${out}/naraz-${String(frame + 1).padStart(2, '0')}.png` });
    if (frame === 0) await page.keyboard.down('KeyW');
  }
  await page.keyboard.up('KeyW');
  assert.equal(wallFrames[0], 0, 'First frame must precede the collision.');
  assert.ok(wallFrames.at(-1) > 0, 'Last frame must follow the collision.');
  const wall = await page.evaluate(() => {
    const car = window.game.vehicles.current;
    return { strength: car.damage.strength, z: car.damage.z, half: car.carSpec.length / 2 };
  });
  console.log('čelní náraz do zdi:', JSON.stringify(wall));
  assert.ok(wall.strength > 0, 'The wall impact left no damage.');
  assert.ok(wall.z > wall.half * 0.2, 'A frontal wall impact dented the wrong end of the car.');
  console.log('předloha:', JSON.stringify(prepared));
  console.log('po nárazu:', JSON.stringify({ ...after, baselineCalls: baseline }));
  assert.ok(after.playerStrength > 0.5, 'Player body did not receive a visible dent.');
  assert.ok(after.playerBroken > 0, 'No front/rear lamp was marked broken.');
  assert.equal(after.playerHazards, true, 'A stopped damaged vehicle did not arm hazard lights.');
  assert.ok(after.trafficStrength > 0.5 && after.trafficHazards, 'Traffic car was not damaged through the shared impact path.');
  assert.ok(after.debris >= 2, 'The collision did not leave road fragments.');
  assert.ok(after.batchCars > 0, 'Traffic damage did not reach the CarBatch render path.');
  assert.ok(after.calls <= baseline + 2, `Damage added too many draw calls (${baseline} → ${after.calls}).`);
  assert.ok(after.triangles <= 400000, `Damage exceeded the 400k triangle budget (${after.triangles}).`);
  if (errors.length) throw new Error(`Browser console errors:\n${errors.join('\n')}`);
  console.log('✓ bez chyb v konzoli; poškození hráčova i provozního vozu, střepy, hazardy a dávkové vykreslení');
  await page.close();
} finally {
  await browser.close();
}

