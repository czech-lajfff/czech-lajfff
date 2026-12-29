// Player-car physics: analog throttle, steering, braking, body roll, and pitch. Traffic remains untouched.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const shot = process.env.SHOT_PATH ?? 'test-results/vehicle-dynamics/turn-brake.png';
mkdirSync(dirname(shot), { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'low');
  url.searchParams.set('vehicle', 'fire');
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game?.roads?.graph && window.game.vehicles.vehicles.some(v => v.kind === 'fire'), null, { timeout: 120000 });

  const setup = await page.evaluate(async () => {
    const g = window.game, vm = g.vehicles;
    const fire = vm.vehicles.find(v => v.kind === 'fire');
    if (!fire) throw Error('Missing fire tender');
    const x = fire.pos.x, z = fire.pos.z;
    const mappedSurface = vm.roadSurfaceAt(x, z);
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 999, true);
    vm.roadWet = 0; vm.snowCover = 0; vm.roadSurfaceAt = () => 'asphalt';
    // Use a controlled acceleration run across the square, without collisions with streamed obstacles.
    g.collision.resolve = (nx, nz) => ({ x: nx, z: nz, hit: false });
    g.player.spawn(x, z - 2, 0);
    vm.enter(fire);
    if (vm.current !== fire) throw Error('Failed to enter the fire tender');
    g.rig.setMode(12, 3.2, true);
    g.rig.yaw = Math.PI + 0.6; g.rig.pitch = 0.16; g.rig.snap();
    g.rig.update = () => {
      const sin = Math.sin(fire.heading), cos = Math.cos(fire.heading);
      g.camera.position.set(fire.pos.x + 5 * cos + 6 * sin, fire.pos.y + 2.8, fire.pos.z - 5 * sin + 6 * cos);
      g.camera.lookAt(fire.pos.x, fire.pos.y + 1.2, fire.pos.z);
    };
    window.__dynamicsFire = fire;
    const physics = await import('/src/vehicles/roadPhysics.ts');
    const empty = physics.pedalAccelerationMps2(fire.carSpec, 0, 0, 1, fire.spec.maxSpeed, 0.8);
    const full = physics.pedalAccelerationMps2(fire.carSpec, fire.payloadKg, 0, 1, fire.spec.maxSpeed, 0.8);
    if (!(empty > full && fire.payloadKg === fire.carSpec.payloadCapacityKg)) throw Error('A full tank must weigh more and accelerate more slowly');
    return { empty, full, load: fire.payloadKg, mappedSurface };
  });
  assert.ok(setup.empty > setup.full, JSON.stringify(setup));
  assert.equal(setup.load, 4000);
  assert.ok(['asphalt', 'sett', 'paving', 'concrete', 'unpaved'].includes(setup.mappedSurface), setup.mappedSurface);
  await page.waitForFunction(() => window.game.player.mode === 'vehicle' && window.game.touchContext() === 'vehicle');

  // Touch controls expose an analog virtual key.
  const beforeTouch = await page.evaluate(() => window.__dynamicsFire.speed);
  await page.evaluate(() => { window.game.input.setVirtual('KeyW', 0.35); });
    await waitForSim(page, 0.35, Math.max(30_000, (0.35) * 6000));
  const afterTouch = await page.evaluate(() => window.__dynamicsFire.speed);
  await page.evaluate(() => window.game.input.setVirtual('KeyW', 0));
  assert.ok(afterTouch > beforeTouch + 0.04, `Touch throttle did not respond: ${beforeTouch} → ${afterTouch}`);

  // The physical keyboard key remains a full, smooth input.
  const beforeKey = await page.evaluate(() => window.__dynamicsFire.speed);
  await page.keyboard.down('KeyW');
  await waitForSim(page, 0.35, Math.max(30_000, (0.35) * 6000) * T);
  await page.keyboard.up('KeyW');
  const afterKey = await page.evaluate(() => window.__dynamicsFire.speed);
  assert.ok(afterKey > beforeKey + 0.08, `Keyboard throttle did not accelerate: ${beforeKey} → ${afterKey}`);

  // A standard gamepad sends continuous values through the same Input.axis as touch.
  await page.evaluate(async () => {
    const g = window.game, v = window.__dynamicsFire;
    // At 18 m/s the grip limit applies and body roll is visible in the test screenshot.
    v.speed = 18;
    g.input.setPad('KeyA', 0.45);
    g.input.setPad('KeyW', 0.25);
    await g.waitSim(0.5);
  });
  const corner = await page.evaluate(() => ({
    speed: window.__dynamicsFire.speed,
    heading: window.__dynamicsFire.heading,
    roll: window.__dynamicsFire.lean,
    steer: window.__dynamicsFire.steerAngle,
  }));
  await page.evaluate(() => { window.game.input.clearPad(); });
  assert.ok(corner.speed > 0 && Math.abs(corner.steer) > 0.02, JSON.stringify(corner));
  assert.ok(Math.abs(corner.heading) > 0.01 && Math.abs(corner.roll) > 0.1, JSON.stringify(corner));

  // Wet paving limits braking by surface grip while the body pitches smoothly about its centre of gravity.
  const braking = await page.evaluate(async () => {
    const g = window.game, v = window.__dynamicsFire, physics = await import('/src/vehicles/roadPhysics.ts');
    v.speed = 10;
    g.vehicles.roadSurfaceAt = () => 'paving';
    g.vehicles.roadWet = 1;
    const wetPavingDistance = physics.brakingDistanceM(v.speed,
      physics.brakingDecelerationMps2(v.carSpec, v.payloadKg, physics.roadFriction('paving', 1)));
    g.vehicles.roadWet = 0; g.vehicles.snowCover = 1;
    const packedSnowDistance = physics.brakingDistanceM(v.speed,
      physics.brakingDecelerationMps2(v.carSpec, v.payloadKg, physics.roadFriction('paving', 0, 1)));
    g.vehicles.snowCover = 0; g.vehicles.roadWet = 1;
    g.input.setVirtual('KeyA', 0.45);
    g.input.setVirtual('KeyS', 0.8);
    await g.waitSim(0.22);
    return { speed: v.speed, pitch: v.pitch, wetPavingDistance, packedSnowDistance };
  });
  assert.ok(braking.speed < 10 && braking.pitch > 0.01, JSON.stringify(braking));
  assert.ok(braking.packedSnowDistance > braking.wetPavingDistance, JSON.stringify(braking));
  const renderedTilt = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const batch = window.game.vehicles.parkedCars;
    const i = Array.from({ length: batch.count }, (_, n) => n).find(n => batch.bodyAt(n)?.body === 'fire');
    if (i === undefined) throw Error('Fire tender is missing from CarBatch');
    const matrix = new T.Matrix4();
    batch.mesh.getMatrixAt(batch.ids[i], matrix);
    const rotation = new T.Euler().setFromRotationMatrix(matrix, 'YXZ');
    return { pitch: rotation.x, roll: rotation.z };
  });
  assert.ok(renderedTilt.pitch > 0.01 && Math.abs(renderedTilt.roll) > 0.01, JSON.stringify(renderedTilt));

  // Capture the visible mass-dependent body response, not just the calculation core.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('#hud,#minimap,.hud,#prompt,#toasts')) el.style.visibility = 'hidden';
  });
  await page.screenshot({ path: shot });
  await page.evaluate(() => { window.game.input.setVirtual('KeyA', 0); window.game.input.setVirtual('KeyS', 0); });
  assert.deepEqual(errors, []);
  console.log(`Player handling, grip, body roll, and pitch: OK (${shot}).`);
} finally {
  await browser.close();
}
