// GAME_URL=... PW_GL=mesa xvfb-run -a node tests/dev/pedestrian-fall.mjs [--shots=directory]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await startGame(page, { buttonTimeout: 30_000, ready: false });
  await page.waitForFunction(() => window.game.started && window.game.peds.roads && window.game.peds.dress, null, { timeout: 30_000 * T });
  await page.waitForFunction(() => !window.game.world.missingAround(8, 8).missing, null, { timeout: 90_000 * T });
  await clearWeather(page);
  await page.evaluate(() => window.game.physics.loadAfterFrame());
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 30_000 * T });

  const setup = await page.evaluate(async () => {
    const g = window.game, sys = g.peds;
    const { generatePerson } = await import('/src/people/generator.ts');
    const { pedHazardMemory } = await import('/src/city/PedHazards.ts');
    const { STATE } = await import('/src/people/rig.ts');
    const x = 7, z = 5, y = g.collision.groundAt(x, z).y, wallZ = z + 1.55;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600;
    g.roads.traffic.enabled = false; sys.density = 0; sys.timer = 1e9; sys.rain = 0; sys.peds = [];
    g.player.spawn(x, z, 0); g.player.update = () => {};
    g.rig.update = () => {};
    document.getElementById('hud-prompt').style.display = 'none';
    document.getElementById('hud-help').style.display = 'none';
    g.camera.position.set(x + 3.65, y + 1.65, z - 0.15);
    g.camera.lookAt(x + 0.2, y + 0.9, z + 0.45);
    g.collision.addSegs('dev:pedestrian-fall-wall', [{ ax: x - 1.2, az: wallZ, bx: x + 1.2, bz: wallZ, base: y - 0.1, top: y + 2.5, id: -239 }]);
    // Přestavba statik po změně středu ověří i právě přidanou zeď; kamera zůstává na místě.
    g.player.spawn(x + 11, z, 0); await g.waitSim(0.12);
    g.player.spawn(x, z, 0); await g.waitSim(0.12);
    const seed = 78, look = generatePerson(seed, { temp: 24, month: 6 });
    const path = { pts: [x - 5, z + 0.65, x + 5, z + 0.65], cum: [0, 10], len: 10, bridge: false, loop: true, xs: [], key: 'dev:ped-fall', src: { key: 'dev:ped-fall' } };
    const ped = {
      x, y, z: z + 0.65, h: 0, vx: 0, vz: 0, s: 5, dir: 1, speed: 1.25, pause: 99,
      state: STATE.STAND, lat: 0, side: 0, seed, path, look, umbrella: false, umbrellaColor: 0,
      draw: null, hazard: pedHazardMemory(), hitCd: 0, lastX: null, lastXt: 0, xing: null,
    };
    sys.peds = [ped];
    const caps = [];
    for (let i = 0; i < 4; i++) caps.push(g.physics.startPedestrianFall(look, x + i * 0.5, y, z - 3, 0, { x: 0, y: 0.45, z: 1 }));
    const capCount = caps.filter(handle => handle?.active).length;
    const ragdollBodies = caps.find(handle => handle?.active)?.fall.bodies.length ?? 0;
    const ragdollJoints = g.physics.world.impulseJoints.len();
    const chosen = caps.flatMap((handle, i) => handle?.active ? [i] : []);
    for (const handle of caps) g.physics.cancelPedestrianFall(handle);
    return { ped, x, y, z, wallZ, capCount, ragdollBodies, ragdollJoints,
      chosen, jointsAfterCancel: g.physics.world.impulseJoints.len(),
      sceneCalls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
  });

  const screenshotPaused = async (path) => {
    await page.evaluate(() => { window.game.pauseMenu.open = true; });
    if (shots) await page.screenshot({ path, timeout: 30_000 * T });
    await page.evaluate(() => { window.game.pauseMenu.open = false; });
  };

  // Osmice snímků před kontaktem, pevná kamera a interval 0,15 s simulace.
  for (let i = 0; i < 8; i++) {
    await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000));
    await screenshotPaused(`${shots}/pred-${String(i + 1).padStart(2, '0')}.png`);
  }
  assert(await page.evaluate(() => Number.isFinite(window.game.peds.list[0]?.y)), 'Výška chodce před nárazem musí zůstat konečná');
  const beforeImpact = await page.evaluate(() => window.game.renderer.info.render.calls);
  const triggered = await page.evaluate(async () => {
    const g = window.game, ped = g.peds.list[0];
    const { pedHazardMemory } = await import('/src/city/PedHazards.ts');
    g.physics.cancelPedestrianFall(ped.fall?.handle);
    ped.x = g.player.pos.x; ped.z = g.player.pos.z + 0.65; ped.y = g.player.pos.y - 0.012;
    ped.fall = undefined; ped.posePhase = undefined; ped.state = 0;
    ped.talkLeft = 4;
    ped.s = 5; ped.pause = 1e9; ped.h = 0; ped.hazard = pedHazardMemory();
    g.peds.stats.knockdowns = 0; g.peds.stats.ragdolls = 0;
    g.player.spawn(g.player.pos.x, g.player.pos.z, 0);
    g.player.vel.set(0, 0, 6.2);
    await g.waitSim(0.05);
    const triggered = { falling: !!ped.fall, state: ped.state, knockdowns: g.peds.stats.knockdowns,
      ragdolls: g.physics.activePedRagdolls, visible: ped.fall?.handle?.avatar.root.parent === g.scene, calls: g.renderer.info.render.calls,
      player: { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z, vx: g.player.vel.x, vy: g.player.vel.y, vz: g.player.vel.z, mode: g.player.mode,
        swimming: g.player.swimming, skating: g.player.skating, ragdoll: g.player.ragdollActive, ui: g.input.uiOpen, outdoors: g.outdoors },
      pedestrian: { x: ped.x, y: ped.y, z: ped.z, xing: !!ped.xing, cooldown: ped.hazard.playerCooldown } };
    g.player.vel.set(0, 0, 0);
    return triggered;
  });
  assert.equal(setup.capCount, 3, `limit ragdollů: ${setup.capCount}`);
  assert.deepEqual(setup.chosen, [1, 2, 3], 'Při souběhu se vykreslí tři těla nejbližší kameře.');
  assert.deepEqual([setup.ragdollBodies, setup.ragdollJoints, setup.jointsAfterCancel], [14, 39, 0], JSON.stringify(setup));
  assert(triggered.falling, JSON.stringify(triggered));
  assert.equal(triggered.knockdowns, 1, JSON.stringify(triggered));
  assert.equal(triggered.ragdolls, 1, JSON.stringify(triggered));
  assert(triggered.visible, 'Pád musí použít viditelný Avatar.');
  assert(triggered.calls <= beforeImpact + 1, `pád přidal víc než jedno tělo: ${beforeImpact} → ${triggered.calls}`);

  // Dvanáct snímků po kontaktu zachytí pád, ležení i začátek vstávání.
  for (let i = 0; i < 12; i++) {
    await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000));
    await screenshotPaused(`${shots}/po-${String(i + 1).padStart(2, '0')}.png`);
    if (i === 4) {
      const mid = await page.evaluate(() => {
        const g = window.game, ped = g.peds.list[0];
        const bones = ped.fall?.handle?.avatar.bones;
        const articulated = bones && [5, 7, 9, 12].some(i => Math.abs(bones[i].quaternion.x) > 0.18);
        return { stage: ped.fall ? 'falling' : 'up', state: ped.state, x: ped.x, y: ped.y, z: ped.z,
          articulated, instanced: ped.draw?.id >= 0, activeBodies: g.physics.activePedRagdolls, collisionFree: !g.collision.resolve(ped.x, ped.z, 0.35, ped.y, 1.8).hit };
      });
      assert(Number.isFinite(mid.y), `Výška padajícího chodce musí zůstat konečná: ${JSON.stringify(mid)}`);
      assert(mid.stage === 'falling' && mid.activeBodies === 1 && mid.articulated && !mid.instanced, JSON.stringify(mid));
      assert(mid.z <= setup.wallZ - 0.35 + 0.03 && mid.collisionFree, JSON.stringify({ ...mid, wallZ: setup.wallZ }));
    }
  }
  const result = await page.evaluate(async () => {
    const g = window.game, ped = g.peds.list[0];
    const { pedHazardMemory } = await import('/src/city/PedHazards.ts');
    await g.waitSim(2.25);
    const recovered = !ped.fall && g.physics.activePedRagdolls === 0;
    const resetPed = (z) => {
      g.physics.cancelPedestrianFall(ped.fall?.handle);
      ped.fall = undefined; ped.posePhase = undefined; ped.state = 0; ped.hitCd = 0;
      ped.x = g.player.pos.x; ped.y = g.collision.groundAt(g.player.pos.x, z).y; ped.z = z;
      ped.hazard = pedHazardMemory(); ped.pause = 1e9;
    };
    g.player.spawn(g.player.pos.x, g.player.pos.z, 0); g.player.mode = 'vehicle';
    resetPed(g.player.pos.z + 0.8);
    const slowCar = { x: g.player.pos.x, y: ped.y, z: g.player.pos.z, fx: 0, fz: 1, speed: 4, halfLength: 2.2, halfWidth: 0.95, beacon: false };
    g.peds.update(1 / 60, slowCar, false);
    const slowCarKnockedDown = !!ped.fall;
    g.physics.cancelPedestrianFall(ped.fall?.handle); ped.fall = undefined; ped.posePhase = undefined; ped.hitCd = 0; ped.state = 0;
    ped.hazard = pedHazardMemory();
    resetPed(g.player.pos.z + 0.8);
    const bike = { ...slowCar, speed: 3.5, halfLength: 0.95, halfWidth: 0.4 };
    g.peds.update(1 / 60, bike, false);
    const twoWheelerKnockedDown = !!ped.fall;
    g.physics.cancelPedestrianFall(ped.fall?.handle); ped.fall = undefined; ped.posePhase = undefined; ped.hitCd = 0; ped.state = 0;
    ped.hazard = pedHazardMemory();
    resetPed(g.player.pos.z + 0.8);
    const fastCar = { ...slowCar, speed: 5 };
    g.peds.update(1 / 60, fastCar, false);
    const fastCarWasNotRagdolled = !ped.fall;
    g.physics.cancelPedestrianFall(ped.fall?.handle); ped.fall = undefined; ped.posePhase = undefined;
    g.player.mode = 'foot';
    return {
      recovered,
      slowCarKnockedDown,
      twoWheelerKnockedDown,
      fastCarWasNotRagdolled,
      state: ped.state, x: ped.x, y: ped.y, z: ped.z,
      wallClear: !g.collision.resolve(ped.x, ped.z, 0.35, ped.y, 1.8).hit,
      beforeWall: true,
      activeBodies: g.physics.activePedRagdolls,
      calls: g.renderer.info.render.calls,
      triangles: g.renderer.info.render.triangles,
      elapsed: ped.fall?.elapsed ?? null,
    };
  });
  assert(Number.isFinite(result.y), `Výška chodce po vstávání musí zůstat konečná: ${JSON.stringify(result)}`);
  assert(result.recovered, JSON.stringify(result));
  assert(result.slowCarKnockedDown && result.twoWheelerKnockedDown && result.fastCarWasNotRagdolled, JSON.stringify(result));
  assert(result.wallClear, JSON.stringify(result));
  assert.equal(result.activeBodies, 0, JSON.stringify(result));
  assert(result.triangles <= 400_000, `triangles ${result.triangles}`);
  if (shots) {
    for (const obstacle of ['wall', 'curb']) {
      for (const impact of ['runner', 'bike', 'car']) {
        await page.evaluate(async ({ obstacle, impact, setup }) => {
          const g = window.game, sys = g.peds, ped = sys.list[0], { x, y, z, wallZ } = setup;
          const { pedHazardMemory } = await import('/src/city/PedHazards.ts');
          const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
          const { BoxGeometry, Mesh, MeshStandardMaterial } = await import('/node_modules/three/build/three.module.js');
          if (g.pedFallTestObstacle) {
            g.pedFallTestObstacle.removeFromParent();
            g.pedFallTestObstacle.geometry.dispose();
            g.pedFallTestObstacle.material.dispose();
          }
          const wallHeight = obstacle === 'wall' ? 2.5 : 0.18;
          const prop = new Mesh(new BoxGeometry(2.6, wallHeight, 0.15), new MeshStandardMaterial({ color: '#b7a792' }));
          prop.position.set(x, y + wallHeight * 0.5, wallZ + 0.07);
          g.scene.add(prop);
          g.pedFallTestObstacle = prop;
          g.collision.removeTile('dev:pedestrian-fall-wall');
          g.collision.addSegs('dev:pedestrian-fall-wall', [{
            ax: x - 1.3, az: wallZ, bx: x + 1.3, bz: wallZ, base: y - 0.06,
            top: y + wallHeight, id: -239,
          }]);
          g.physics.cancelPedestrianFall(ped.fall?.handle);
          g.player.spawn(x + 11, z, 0);
          await g.waitSim(0.15);
          g.player.spawn(x, z, 0);
          await g.waitSim(0.15);
          Object.assign(ped, { x, y: g.player.pos.y - 0.012, z: z + 0.65, h: 0, vx: 0, vz: 0,
            fall: undefined, returnFromFall: undefined, state: 0, posePhase: undefined, path: setup.ped.path,
            s: 5, lat: 0, xing: null, pause: 1e9, talkLeft: 4, hitCd: 0, hazard: pedHazardMemory() });
          if (impact === 'runner') {
            g.player.vel.set(0, 0, 6.2);
            await g.waitSim(0.05);
            g.player.vel.set(0, 0, 0);
          } else {
            const bike = impact === 'bike';
            const vehicle = new Vehicle(bike ? 'ebike' : 'car', x, z - (bike ? 0.25 : 1.2), 0, bike ? '#367a93' : '#983933');
            g.vehicles.addVehicle(vehicle);
            g.player.mode = 'vehicle';
            const hazard = {
              x: vehicle.pos.x, y: ped.y, z: vehicle.pos.z, fx: 0, fz: 1, speed: bike ? 3.6 : 4,
              halfLength: bike ? 1 : 2.2, halfWidth: bike ? 0.4 : 0.95, beacon: false,
            };
            sys.update(1 / 60, hazard, false);
            g.player.mode = 'foot';
            g.player.spawn(x - 1.2, z - 0.5, 0);
            g.pedFallTestVehicle = vehicle;
          }
          if (!ped.fall?.handle?.avatar.root.visible) throw Error(`Chybí ragdoll: ${impact}, ${obstacle} ${JSON.stringify({
            player: g.player.pos, mode: g.player.mode, ui: g.input.uiOpen, ped: { x: ped.x, y: ped.y, z: ped.z }, state: ped.state,
          })}`);
        }, { obstacle, impact, setup });
        for (let i = 0; i < 12; i++) {
          await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000));
          await screenshotPaused(`${shots}/${obstacle}-${impact}-${String(i + 1).padStart(2, '0')}.png`);
        }
        if (obstacle === 'wall' && impact === 'runner') {
          for (let i = 0; i < 12; i++) {
            await waitForSim(page, 0.15, Math.max(30_000, (0.15) * 6000));
            await screenshotPaused(`${shots}/recovery-${String(i + 1).padStart(2, '0')}.png`);
          }
        }
        await page.evaluate(async (recoveryShown) => {
          const g = window.game;
          if (g.pedFallTestVehicle) {
            g.vehicles.removeVehicle(g.pedFallTestVehicle);
            delete g.pedFallTestVehicle;
          }
          await g.waitSim(recoveryShown ? 0.5 : 2.3);
          if (g.physics.activePedRagdolls) throw Error('Ragdoll se po vstávání neuvolnil.');
        }, obstacle === 'wall' && impact === 'runner');
      }
    }
  }
  await page.evaluate(() => {
    const g = window.game;
    g.collision.removeTile('dev:pedestrian-fall-wall');
    if (g.pedFallTestObstacle) {
      g.pedFallTestObstacle.removeFromParent();
      g.pedFallTestObstacle.geometry.dispose();
      g.pedFallTestObstacle.material.dispose();
      delete g.pedFallTestObstacle;
    }
  });
  console.log('Pád chodce, vstávání, fyzikální limit a zeď:', { setup, triggered, result });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
