// Hratelné časovky na pěších cestách Stromovky, Letné, náplavky a Petřína.
// `--motion` dokončí všechny okruhy pohybem hráče a uloží záběry.
// `--baseline` uloží shodný záběr bez trasy před změnou; běžný běh ověří telefon, dotyk, čas, mezičasy a ducha rekordu.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const motion = process.argv.includes('--motion');
const out = process.env.G50_SHOTS ?? 'test-results/running-routes';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 7, 15]);
  const url = gameUrl(); url.searchParams.set('quality', 'medium'); url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { input: 'mouse', buttonTimeout: 60_000 * T, ready: false });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game; g.time.setDate(2026, 7, 15); g.time.seconds = 7.5 * 3600;
    g.city.weather.force('clear', 999, true); g.city.weather.temp = 20; g.city.weather.wet = 0; g.city.weather.snowCover = 0;
  });
  await page.waitForFunction(() => window.game.running?.ready && window.game.running.routeList.length === 4, null, { timeout: 120_000 * T });
  if (motion) {
    await runPhysicalCourses(page, out);
    assert.deepEqual(errors, [], `console errors: ${errors.join(' | ')}`);
  } else {
  const start = await page.evaluate(() => {
    const g = window.game, c = g.running.routeList.find(route => route.id === 'stromovka');
    const p = c.start, next = c.path.slice(2, 4), yaw = Math.atan2(next[0] - p.x, next[1] - p.z);
    g.player.spawn(p.x, p.z, yaw);
    g.rig.follow = false; g.rig.yaw = yaw; g.rig.pitch = 0.14;
    g.rig.targetDistance = 11; g.rig.distance = 11; g.rig.height = 1.1;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    return { x: p.x, z: p.z };
  });
  await page.waitForFunction(({ x, z }) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 180) && !g.world.pendingApply && !g.terrain.uploading;
  }, start, { timeout: 180_000 * T });
  await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
  if (baseline) {
    // Hide the course system to produce the unmodified shot from the exact same camera and clock.
    await page.evaluate(() => window.game.running.setGraph(null));
    await waitForSim(page, 0.25, Math.max(30_000, (0.25) * 6000));
    await page.screenshot({ path: `${out}/pred-stromovkou.png` });
    assert.deepEqual(errors, []);
    console.log('✓ Snímek před změnou: Stromovka bez běžecké trasy');
  } else {
    await page.waitForFunction(() => window.game.running.routeList.length === 4);
    const courseInfo = await page.evaluate(() => {
      const g = window.game, c = g.running.routeList.find(route => route.id === 'stromovka');
      return { distance: c.distanceMeters, start: c.start, bestBefore: g.sport.serialize().routeTimes.stromovka ?? null };
    });
    assert.ok(courseInfo.distance > 2500 && courseInfo.distance < 3500, `stromovka graph length: ${courseInfo.distance}`);

    // The phone app is reachable and operable with touch; it marks the physical start, not a teleport.
    await page.waitForSelector('#touch [data-touch="phone"]:visible', { timeout: 30_000 * T });
    await page.locator('#touch [data-touch="phone"]').click();
    await page.locator('#phone [data-a="running"]').click();
    await page.waitForFunction(() => document.querySelector('#phone')?.textContent?.includes('Stromovka'));
    await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'en' }); });
    await page.waitForFunction(() => document.querySelector('#phone h2')?.textContent?.includes('Running routes') &&
      document.querySelector('#phone')?.textContent?.includes('The time trial starts'));
    await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, language: 'cs' }); });
    await page.waitForFunction(() => document.querySelector('#phone h2')?.textContent?.includes('Běžecké trasy'));
    await page.locator('#phone [data-a="running:mark"][data-v="stromovka"]').click();
    await page.locator('#touch [data-touch="close"]').click();
    await page.waitForFunction(() => window.game.offerKeys.e && document.getElementById('hud-prompt')?.textContent?.includes('Stromovka'));
    await page.locator('#touch [data-touch="run"]').click();
    assert.ok(await page.locator('#touch [data-touch="run"]').evaluate(el => el.classList.contains('on')));
    await page.locator('#touch [data-touch="run"]').click();
    await page.locator('#touch [data-touch="e"]').click();
    await page.waitForFunction(() => window.game.running.active, null, { timeout: 20_000 * T });
    assert.match(await page.locator('#hud-run').textContent(), /Stromovka/);

    // Feed fixed samples to the clock and recorder. The --motion run separately exercises player physics.
    const result = await page.evaluate(() => {
      const g = window.game, course = g.running.routeList.find(route => route.id === 'stromovka');
      const { path, cumulative, distanceMeters } = course;
      const at = (distance) => {
        let lo = 0, hi = cumulative.length - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cumulative[mid] <= distance) lo = mid; else hi = mid; }
        const ax = path[lo * 2], az = path[lo * 2 + 1], bx = path[hi * 2], bz = path[hi * 2 + 1];
        const len = cumulative[hi] - cumulative[lo], f = len > 0 ? (distance - cumulative[lo]) / len : 0;
        return { x: ax + (bx - ax) * f, z: az + (bz - az) * f };
      };
      const p = g.player.pos;
      let step = 0;
      for (let d = 2; d < distanceMeters; d += 2) {
        const point = at(d), y = g.collision.groundAt(point.x, point.z).y;
        p.set(point.x, y, point.z); g.player.vel.set(0, 0, 0);
        g.simTime += 0.4; g.sport.update();
        if (++step % 3 === 0) g.running.update();
        if (!g.running.active) break;
      }
      if (g.running.active) {
        const point = at(distanceMeters), y = g.collision.groundAt(point.x, point.z).y;
        p.set(point.x, y, point.z); g.player.vel.set(0, 0, 0);
        g.simTime += 0.4; g.sport.update(); g.running.update();
      }
      const saved = g.sport.serialize();
      return { run: g.sport.current, time: saved.routeTimes.stromovka, ghost: saved.routeGhosts.stromovka,
        money: g.economy.money, fitness: g.player.skills.fitness };
    });
    assert.equal(result.run.state, 'done', JSON.stringify(result.run));
    assert.ok(result.time > 400 && result.time < 1000, `graph-time at 5 m/s: ${result.time}`);
    assert.equal(result.run.result.splits.length, 2);
    assert.ok(result.ghost.samples.length > 100 && result.ghost.splits.length === 2);
    assert.equal(result.money, 1500, 'a time trial does not award money');
    assert.equal(result.fitness, 0, 'the test route driver does not inject duplicate training');
    // Reload proves the route time, split history and ghost are part of the additive local save.
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
    await startGame(page, { input: 'mouse', buttonTimeout: 60_000 * T, ready: false });
    await page.waitForFunction(() => window.game?.started && window.game.running?.ready && window.game.running.routeList.length === 4,
      null, { timeout: 180_000 * T });
    await page.evaluate(() => {
      const g = window.game, c = g.running.routeList.find(route => route.id === 'stromovka');
      g.time.setDate(2026, 7, 15); g.time.seconds = 7.5 * 3600;
      g.city.weather.force('clear', 999, true); g.city.weather.temp = 20; g.city.weather.wet = 0; g.city.weather.snowCover = 0;
      const next = c.path.slice(2, 4), yaw = Math.atan2(next[0] - c.start.x, next[1] - c.start.z);
      g.player.spawn(c.start.x, c.start.z, yaw);
      g.rig.follow = true; g.rig.yaw = yaw; g.rig.pitch = 0.14;
      g.rig.targetDistance = 11; g.rig.distance = 11; g.rig.height = 1.1;
      g.rig.target.copy(g.player.pos); g.rig.snap();
    });
    await waitForSim(page, 0.4, Math.max(30_000, (0.4) * 6000));
    assert.equal(await page.evaluate(() => window.game.sport.serialize().routeTimes.stromovka), result.time);
    assert.equal(await page.evaluate(() => window.game.sport.serialize().routeGhosts.stromovka.splits.length), 2);
    await page.waitForFunction(() => window.game.offerKeys.e, null, { timeout: 30_000 * T });
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.running.active, null, { timeout: 20_000 * T });
    const trainingBefore = await page.evaluate(() => ({ fitness: window.game.player.skills.fitness, energy: window.game.energy.level }));
    await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
    try { await waitForSim(page, 2, Math.max(30_000, (2) * 6000)); }
    finally { await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); }
    const trainingAfter = await page.evaluate(() => ({ fitness: window.game.player.skills.fitness, energy: window.game.energy.level }));
    assert.ok(trainingAfter.fitness > trainingBefore.fitness, 'ordinary running distance trains fitness once');
    assert.ok(trainingAfter.energy < trainingBefore.energy, 'ordinary running consumes real-time energy');
    await page.evaluate(() => {
      const g = window.game, c = g.running.routeList.find(route => route.id === 'stromovka');
      const { path, cumulative } = c;
      const at = d => {
        let lo = 0, hi = cumulative.length - 1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cumulative[mid] <= d) lo = mid; else hi = mid; }
        const f = (d - cumulative[lo]) / (cumulative[hi] - cumulative[lo]);
        return { x: path[2 * lo] + (path[2 * lo + 2] - path[2 * lo]) * f, z: path[2 * lo + 1] + (path[2 * lo + 3] - path[2 * lo + 1]) * f };
      };
      const from = Math.max(2, Math.floor(g.running.distance / 2) * 2);
      for (let d = from + 2, i = 0; d <= 36; d += 2, i++) {
        const { x, z } = at(d);
        g.player.pos.set(x, g.collision.groundAt(x, z).y, z); g.player.vel.set(0, 0, 0);
        g.simTime += 0.4; g.sport.update();
        if (i % 3 === 0) g.running.update();
      }
      g.running.update();
    });
    assert.equal(await page.evaluate(() => window.game.running.ghostAvatar.root.visible), true, 'personal-best ghost is shown during a replay');
    const renderUsage = await page.evaluate(() => {
      const g = window.game, r = g.renderer, ghost = g.running.ghostAvatar.root;
      const automatic = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.info.autoReset = true;
      r.render(g.scene, g.camera);
      const { calls, triangles } = r.info.render;
      ghost.visible = false;
      r.render(g.scene, g.camera);
      const ghostCalls = calls - r.info.render.calls;
      ghost.visible = true;
      r.shadowMap.autoUpdate = automatic;
      return { calls, triangles, ghostCalls };
    });
    assert.ok(renderUsage.ghostCalls <= 1, `ghost draw calls: ${renderUsage.ghostCalls}`);
    assert.ok(renderUsage.calls <= 150 && renderUsage.triangles <= 400_000, `active run render budget: ${JSON.stringify(renderUsage)}`);
    await page.waitForFunction(() => document.querySelector('#hud-notify')?.childElementCount === 0, null, { timeout: 20_000 * T });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
    await page.evaluate(() => { const w = window.game.city.weather; w.force('clear', 999, true); w.temp = 20; w.wet = 0; w.snowCover = 0; });
    await page.screenshot({ path: `${out}/po-stromovce.png` });

    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !window.game.running.active, null, { timeout: 15_000 * T });
    assert.deepEqual(errors, [], `console errors: ${errors.join(' | ')}`);
    console.log(`✓ Stromovka ${Math.round(courseInfo.distance)} m: dotykový start, oba mezičasy, PB duch +${renderUsage.ghostCalls} draw call, ${renderUsage.calls} draw calls / ${renderUsage.triangles} triangles, uložení ${result.time.toFixed(1)} s; bez chyb v konzoli`);
  }
  }
} finally {
  await browser.close();
}


async function runPhysicalCourses(page, out) {
  const ids = await page.evaluate(() => window.game.running.routeList.map(course => course.id));
  ids.sort((a, b) => Number(b === 'naplavka') - Number(a === 'naplavka'));
  for (const id of ids) {
    await page.evaluate(id => {
      const g = window.game, course = g.running.routeList.find(c => c.id === id);
      g.pauseMenu.open = true;
      g.player.spawn(course.start.x, course.start.z, 0, course.heightAt(0));
      g.routeDriver = {
        course, segment: 0, ticks: 0, stalled: 0, meters: 0, yaw: 0, avoidance: null, turns: 0,
        bridgeMeters: 0, underpassMeters: 0, steepMeters: 0, shot: 0,
        marks: (id === 'naplavka' ? [0.025, 0.19, 0.44, 0.61, 0.96] : [0.025, 0.24, 0.50, 0.74, 0.96])
          .map(f => f * course.distanceMeters),
      };
      if (!g.running.start(id)) throw new Error(`Start okruhu ${id} nešel aktivovat`);
    }, id);

    let result;
    let lastStepAt = Date.now();
    do {
      result = await page.evaluate(() => {
        const g = window.game, d = g.routeDriver, p = g.player;
        const { path, cumulative } = d.course;
        const nearby = g.world.pendingApply === 0 && g.world.isAreaLoaded(p.pos.x, p.pos.z, 145);
        g.world.update(p.pos.x, p.pos.z, 20);
        if (!nearby) return { loading: true };
        g.input.uiOpen = false;
        g.input.setVirtual('KeyW', 1);
        for (let frame = 0; frame < 1100 && g.running.active; frame++) {
          const i = d.segment, last = cumulative.length - 2;
          const ax = path[i * 2], az = path[i * 2 + 1], bx = path[i * 2 + 2], bz = path[i * 2 + 3];
          const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
          const along = ((p.pos.x - ax) * dx + (p.pos.z - az) * dz) / length;
          const nearEnd = Math.hypot(p.pos.x - bx, p.pos.z - bz);
          if (i < last && (nearEnd < 0.35 || (nearEnd < 0.8 && along >= length))) {
            d.segment++;
            continue;
          }
          const target = i === last && nearEnd < 1.2
            ? length + 1.5
            : Math.max(0, Math.min(i === last ? length + 2 : length, along + 1.12));
          const tx = ax + dx * target / length, tz = az + dz * target / length;
          const beforeX = p.pos.x, beforeZ = p.pos.z, beforeY = p.pos.y;
          const forward = Math.atan2(tx - beforeX, tz - beforeZ);
          if (d.avoidance && d.ticks >= d.avoidance.until) d.avoidance = null;
          if (!d.avoidance && d.stalled >= 8) {
            for (const turn of [0.42, -0.42, 0.78, -0.78, 1.15, -1.15, 1.48, -1.48, 1.83, -1.83]) {
              const yaw = forward + turn;
              const clear = [0.14, 0.34].every(reach => {
                const px = beforeX + Math.sin(yaw) * reach;
                const pz = beforeZ + Math.cos(yaw) * reach;
                const ground = g.collision.groundAt(px, pz, beforeY);
                const offset = Math.abs((px - ax) * dz - (pz - az) * dx) / length;
                return offset <= 1.25 && !ground.water && Math.abs(ground.y - beforeY) <= 0.65 &&
                  !g.collision.resolve(px, pz, 0.35, beforeY).hit;
              });
              if (!clear) continue;
              d.avoidance = { yaw, until: d.ticks + 20 };
              d.turns++;
              break;
            }
          }
          d.yaw = d.avoidance?.yaw ?? forward;
          g.input.setVirtual('ShiftLeft', nearEnd > 3.8 && !d.avoidance ? 1 : 0);
          p.update(1 / 60, d.yaw, 100, false, 7);
          g.simTime += 1 / 60;
          g.sport.update();
          if (d.ticks % 3 === 0) g.running.update();
          const walked = Math.hypot(p.pos.x - beforeX, p.pos.z - beforeZ);
          const ground = g.collision.groundAt(p.pos.x, p.pos.z, p.pos.y);
          if (ground.bridge) d.bridgeMeters += walked;
          else if (g.bridges.deckAt(p.pos.x, p.pos.z) !== null) d.underpassMeters += walked;
          if (Math.abs(p.pos.y - beforeY) > walked * 0.18) d.steepMeters += walked;
          d.stalled = walked < 0.006 ? d.stalled + 1 : 0;
          d.meters = Math.max(d.meters, cumulative[i] + Math.max(0, Math.min(length, along)));
          d.ticks++;
          if (p.swimming || d.stalled > 160 || d.ticks > 160000) {
            g.input.setVirtual('KeyW', 0); g.input.setVirtual('ShiftLeft', 0);
            g.camera.position.set(p.pos.x-3, p.pos.y+2.2, p.pos.z-4);
            g.camera.lookAt(p.pos.x+1.5,p.pos.y+0.6,p.pos.z+1.5);
            return { problem: p.swimming ? 'voda' : 'bez postupu', current: p.pos.toArray(),
              pose: { mode: p.mode, onGround: p.onGround, state: p.moveState, vel: p.vel.toArray(), turns: d.turns },
              nearby: g.collision.vehicleSegmentsNear(p.pos.x, p.pos.z, 1.4, p.pos.y, 1.8),
              target: [tx, tz], segment: i, gate: g.sport.current?.nextGate, meters: d.meters,
              expected: d.course.sportRoute.gates[g.sport.current?.nextGate],
              route: [ax, az, bx, bz], ground: g.collision.groundAt(tx, tz, p.pos.y),
              wall: g.collision.resolve(tx, tz, 0.35, p.pos.y) };
          }
          if (d.shot < d.marks.length && d.meters >= d.marks[d.shot]) break;
        }
        g.input.setVirtual('KeyW', 0); g.input.setVirtual('ShiftLeft', 0);
        g.running.update();
        if (d.shot < d.marks.length && d.meters >= d.marks[d.shot]) {
          const dx = Math.sin(d.yaw), dz = Math.cos(d.yaw);
          g.camera.position.set(p.pos.x - 2.45 * dx + 0.85 * dz, p.pos.y + 1.68, p.pos.z - 2.45 * dz - 0.85 * dx);
          g.camera.lookAt(p.pos.x + 3.8 * dx, p.pos.y + 0.76, p.pos.z + 3.8 * dz);
          d.shot++;
          return { shot: d.shot, meters: d.meters };
        }
        const state = g.sport.current?.state;
        return { done: !g.running.active, state, gate: g.sport.current?.nextGate, meters: d.meters,
          bridge: d.bridgeMeters, underpass: d.underpassMeters, steep: d.steepMeters, turns: d.turns, seconds: d.ticks / 60,
          expected: d.course.sportRoute.gates[g.sport.current?.nextGate] };
      });
      if (result.loading) {
        if (Date.now() - lastStepAt > 60_000 * T) throw new Error(`Dlaždice okruhu ${id} se nenačetly`);
        await page.waitForTimeout(100);
      } else lastStepAt = Date.now();
      if (result.shot) {
        // The driver pauses the game loop, so refresh the camera-dependent terrain before capturing it.
        await page.evaluate(() => {
          const g = window.game, { x, z } = g.player.pos;
          g.terrain.follow(g.camera.position);
          g.buildings.updateLod(g.camera.position);
          void g.updateDetail(x, z, true);
        });
        await page.waitForFunction(() => {
          const g = window.game;
          g.terrain.pumpUploads(g.renderer, 8 << 20);
          return !g.detail.busy && !g.terrain.uploading;
        }, null, { timeout: 30_000 * T });
        await page.screenshot({ path: `${out}/${id}-${result.shot}.png`, timeout: 30_000 * T });
      } else if (result.problem) {
        await page.screenshot({path: `${out}/${id}-prekazka.png`});
        throw new Error(`${id}: ${JSON.stringify(result)}`);
      }
    } while (!result.done);
    console.log(`✓ Skutečný pohyb ${id}`, JSON.stringify(result));
    assert.equal(result.state, 'done', JSON.stringify(result));
    if (id === 'naplavka') assert.ok(result.bridge >= 600, `dva přeběhy mostů: ${result.bridge} m`);
  }

  await page.evaluate(() => {
    const g = window.game, course = g.running.routeList.find(c => c.id === 'naplavka');
    g.maps.overlays.push((ctx, toScreen, _scale, mini) => {
      if (mini) return;
      ctx.save();
      ctx.strokeStyle = '#007b6e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < course.path.length; i += 2) {
        const [x, y] = toScreen(course.path[i], course.path[i + 1]);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    });
    const xs = course.path.filter((_, i) => i % 2 === 0);
    const zs = course.path.filter((_, i) => i % 2 === 1);
    g.maps.toggleBig(true);
    g.maps.zoom = 7;
    g.maps.pan = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
    g.maps.drawBig();
  });
  await page.screenshot({ path: `${out}/naplavka-mapa.png`, timeout: 30_000 * T });
}
