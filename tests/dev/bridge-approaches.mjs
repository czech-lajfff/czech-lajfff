// Free bridge endpoints: check deck coverage over water and walk both directions in-game.
// Run with: PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/bridge-approaches.mjs
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, describe } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const allIds = [38254384, 48056114, 102252345, 115327088, 475918302, 916606235, 904269245, 38104801, 250682927, 34186384];
const only = process.argv.find(arg => arg.startsWith('--only='))?.slice(7);
const ids = only ? only.split(',').map(Number) : allIds;
const frames = process.argv.find(arg => arg.startsWith('--frames='))?.slice(9);
assert.ok(!frames || ids.length === 1, 'Pro snímky vyber jednu trasu přes --only.');
if (frames) mkdirSync(frames, { recursive: true });
assert.ok(ids.every(id => allIds.includes(id)), 'Filtr obsahuje cestu mimo scénář.');
// Pokračování chodníků v OSM 651658580, 170577488 a 904269246.
const approaches = {
  34186384: [
    [[50.0974669, 14.4367176], [50.0974638, 14.4366780], [50.0974549, 14.4366364]],
    [[50.0955720, 14.4368310], [50.0955568, 14.4368231], [50.0955450, 14.4368141], [50.0955022, 14.4367654]],
  ],
  904269245: [
    [[50.0916944, 14.4161543], [50.0916654, 14.4161953]],
  ],
};
const approachPoints = Object.fromEntries(Object.entries(approaches).map(([id, paths]) =>
  [id, paths.map(path => path.map(([lat, lon]) => toLocal(lat, lon)))]));
const browser = await launchBrowser({ longRun: true });
try {
  const viewport = frames ? { width: 640, height: 360 }
    : { width: Number(process.env.BRIDGE_WIDTH ?? 1280), height: Number(process.env.BRIDGE_HEIGHT ?? 720) };
  const page = await browser.newPage({ viewport, locale: 'cs-CZ' });
  if (frames) await page.exposeFunction('saveBridgeFrame', index =>
    page.screenshot({ path: join(frames, `krok-${index}.jpg`), type: 'jpeg', quality: 90 }));
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    if (message.type() === 'log' && (message.text().startsWith('[bridge-walk]') || message.text().startsWith('[bridge-timing]'))) console.log(message.text());
  });
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page, { input: 'mouse', buttonTimeout: 120_000, ready: false });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 });
  await page.evaluate(() => {
    const g = window.game;
    // Pohyb řídí virtuální klávesy. Ztráta zámku myši v Xvfb
    // proto nesmí zastavit simulaci během přesunu mezi lávkami.
    g.input.onLockLost = null;
    g.hud.closeDialog();
    if (g.paused) g.setPaused(false);
    g.time.paused = false;
    g.time.seconds = 12.5 * 3600;
    g.city.weather.force('clear', 48, true);
    g.city.weather.snowCover = 0;
    g.hud.notify = () => {};
  });

  const results = await page.evaluate(async ({ ids, approachPoints, capture }) => {
    const g = window.game, collision = g.collision, outcomes = [];
    for (const id of ids) {
      console.log(`[bridge-walk] ${id} start`);
      const way = g.world.base.bridges.find(candidate => candidate.id === id);
      if (!way) { outcomes.push({ id, error: 'OSM bridge way is missing' }); continue; }
      const points = Array.from(way.p);
      let waterSamples = 0, missingDeck = 0;
      let length = 0;
      for (let i = 2; i < points.length; i += 2) length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
      const samples = Math.max(1, Math.ceil(length / 2));
      for (let k = 0; k <= samples; k++) {
        let remaining = length * k / samples;
        for (let i = 2; i < points.length; i += 2) {
          const ax = points[i - 2], az = points[i - 1], bx = points[i], bz = points[i + 1];
          const span = Math.hypot(bx - ax, bz - az);
          if (remaining > span) { remaining -= span; continue; }
          const t = span ? remaining / span : 0, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
          if (g.terrain.isWater(x, z) || g.terrain.water.pool(x, z)) {
            waterSamples++;
            if (collision.bridges.deckAt(x, z) === null) missingDeck++;
          }
          break;
        }
      }

      let maxJump = 0, swimming = false, ragdoll = false, unfinished = [];
      const path = [];
      for (let i = 0; i < points.length; i += 2) path.push([points[i], points[i + 1]]);
      const outside = ([x, z], [ix, iz]) => {
        const distance = Math.hypot(x - ix, z - iz) || 1;
        return [x + 6 * (x - ix) / distance, z + 6 * (z - iz) / distance];
      };
      const approach = (endpoint, inner) => {
        const mapped = approachPoints[id]?.find(([start]) => Math.hypot(start[0] - endpoint[0], start[1] - endpoint[1]) < 0.5);
        if (!mapped) return [outside(endpoint, inner)];
        const continuation = [];
        let remaining = 6;
        for (let i = 1; i < mapped.length; i++) {
          const [ax, az] = mapped[i - 1], [bx, bz] = mapped[i];
          const length = Math.hypot(bx - ax, bz - az);
          if (length >= remaining || i === mapped.length - 1) {
            const t = remaining / (length || 1);
            continuation.push([ax + (bx - ax) * t, az + (bz - az) * t]);
            break;
          }
          continuation.push(mapped[i]);
          remaining -= length;
        }
        return continuation;
      };
      const start = approach(path[0], path[1]);
      const finish = approach(path.at(-1), path.at(-2));
      if (id === 475918302 || id === 904269245) {
        if (g.terrain.isWater(...start.at(-1))) path.push(...finish);
        else path.unshift(...start.reverse());
        if (g.terrain.isWater(...path[0])) path.reverse();
      } else {
        path.unshift(...start.reverse());
        path.push(...finish);
      }
      const [x0, z0] = path[0];
      if (g.terrain.isWater(x0, z0)) {
        outcomes.push({ id, error: 'Nástup 6 m před lávkou neleží na terénu' });
        continue;
      }
      const yaw0 = Math.atan2(path[1][0] - x0, path[1][1] - z0);
      g.player.mode = 'foot';
      g.player.spawn(x0, z0, yaw0, g.terrain.heightAt(x0, z0));
      g.rig.yaw = yaw0;
      // Zastaví běžnou smyčku; v režimu snímků zachová původní vykreslování.
      for (let frame = 0; frame < (capture ? 7 : 1); frame++) g.stepFrame(50);
      let loadMs = 0, loadWaitMs = 0;
      if (!capture) {
        // Načti skutečné kolize pro celou trasu včetně okolí, než začne chůze.
        const routeSamples = [path[0]];
        for (let i = 1; i < path.length; i++) {
          const [ax, az] = path[i - 1], [bx, bz] = path[i];
          const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 20));
          for (let k = 1; k <= count; k++) routeSamples.push([ax + (bx - ax) * k / count, az + (bz - az) * k / count]);
        }
        const xs = path.map(p => p[0]), zs = path.map(p => p[1]);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
        const started = performance.now();
        do {
          const updateAt = performance.now();
          g.world.update(cx, cz, 30);
          loadMs += performance.now() - updateAt;
          if (routeSamples.every(([x, z]) => g.world.travelReady(x, z, 45))) break;
          if (performance.now() - started > 120_000) throw new Error(`${id}: dlaždice trasy nejsou připravené`);
          const waitAt = performance.now();
          await new Promise(resolve => setTimeout(resolve, 16));
          loadWaitMs += performance.now() - waitAt;
        } while (true);
      }
      console.log('[bridge-timing]', JSON.stringify({ id, phase: 'load', loadMs, waitMs: loadWaitMs }));
      let frameCount = 0, lastFrame = [x0, z0];
      if (capture) {
        document.querySelectorAll('#hud, #minimap').forEach(element => { element.style.visibility = 'hidden'; });
        for (let frame = 0; frame < 80 && g.world.missingAround(x0, z0).missing > 0; frame++) {
          g.stepFrame(50);
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        await window.saveBridgeFrame(frameCount++);
      }
      g.input.setVirtual('KeyW', 1);
      try {
        // Dlouhé přímé úseky rozděl bez změny trasy a koncových bodů.
        // Stejný limit kroků pak na krátkém i dlouhém mostě měří zaseknutí.
        const checkpoints = [path[0]];
        for (let i = 1; i < path.length; i++) {
          const [ax, az] = path[i - 1], [bx, bz] = path[i];
          const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 20));
          for (let k = 1; k < count; k++) checkpoints.push([ax + (bx - ax) * k / count, az + (bz - az) * k / count]);
          checkpoints.push(path[i]);
        }
        for (const [reverse, route] of [[false, checkpoints], [true, [...checkpoints].reverse()]]) {
          const directionAt = performance.now(); let walkMs = 0, waitMs = 0;
          console.log(`[bridge-walk] ${id} ${reverse ? 'return' : 'outbound'}`);
          for (let i = 1; i < route.length; i++) {
            const [tx, tz] = route[i];
            let guard = 0;
            while (Math.hypot(tx - g.player.pos.x, tz - g.player.pos.z) > 0.4 && guard++ < 180) {
              const dx = tx - g.player.pos.x, dz = tz - g.player.pos.z;
              g.rig.yaw = Math.atan2(dx, dz);
              const before = g.player.pos.y;
              const walkAt = performance.now();
              if (capture) {
                g.stepFrame(50);
                g.stepFrame(50);
              } else {
                const calm = g.settings.reducedMotion || g.calmMotion.matches || g.settings.reduceFatigueEffects;
                for (let step = 0; step < 6; step++)
                  g.player.update(1 / 60, g.rig.yaw, g.visibleEnergy, calm, g.time.date.getMonth() + 1);
              }
              walkMs += performance.now() - walkAt;
              if (capture) {
                const waitAt = performance.now();
                await new Promise(resolve => setTimeout(resolve, 0));
                waitMs += performance.now() - waitAt;
              }
              if (capture && !reverse && frameCount < 8 &&
                  Math.hypot(g.player.pos.x - lastFrame[0], g.player.pos.z - lastFrame[1]) >= 1.5) {
                lastFrame = [g.player.pos.x, g.player.pos.z];
                await window.saveBridgeFrame(frameCount++);
              }
              maxJump = Math.max(maxJump, Math.abs(g.player.pos.y - before));
              swimming ||= g.player.swimming || collision.groundAt(g.player.pos.x, g.player.pos.z, g.player.pos.y).water;
              ragdoll ||= g.player.ragdollActive || g.player.moveState === 'hardLand' || g.player.moveState === 'fall';
              if (guard % 50 === 0) console.log(`[bridge-walk] ${id} ${reverse ? 'return' : 'outbound'} ${guard}: ${Math.hypot(tx - g.player.pos.x, tz - g.player.pos.z).toFixed(1)} m left`);
            }
            if (guard >= 180) {
              unfinished.push(`stuck ${reverse ? 'returning' : 'outbound'} at vertex ${i}`);
              const { x, y, z } = g.player.pos;
              const walls = [];
              for (const wall of new Set([...collision.grid.values()].flat())) {
                const dx = wall.bx - wall.ax, dz = wall.bz - wall.az;
                const t = Math.max(0, Math.min(1, ((x - wall.ax) * dx + (z - wall.az) * dz) / (dx * dx + dz * dz || 1)));
                const distance = Math.hypot(x - wall.ax - t * dx, z - wall.az - t * dz);
                if (distance <= 2 && wall.top >= y - 0.2 && wall.base <= y + 1.8) walls.push({ ...wall, distance });
              }
              walls.sort((a, b) => a.distance - b.distance);
              console.log(`[bridge-walk] ${JSON.stringify({
                id, x, y, z, target: [tx, tz],
                simulation: { paused: g.paused, uiOpen: g.input.uiOpen, time: g.simTime, crashed: g.crashed },
                ground: collision.groundAt(x, z, y),
                targetGround: collision.groundAt(tx, tz, y),
                walls: walls.slice(0, 8),
              })}`);
              break;
            }
          }
          console.log('[bridge-timing]', JSON.stringify({ id, phase: reverse ? 'return' : 'outbound',
            elapsedMs: performance.now() - directionAt, walkMs, waitMs }));
          const [xe, ze] = route.at(-1);
          if (Math.hypot(xe - g.player.pos.x, ze - g.player.pos.z) > 1.1) unfinished.push(`${reverse ? 'return' : 'outbound'} endpoint not reached`);
        }
      } finally { g.input.setVirtual('KeyW', 0); }
      const result = { id, length: +length.toFixed(1), waterSamples, missingDeck, maxJump: +maxJump.toFixed(3), swimming, ragdoll, unfinished };
      console.log(`[bridge-walk] ${JSON.stringify(result)}`);
      outcomes.push(result);
    }
    return outcomes;
  }, { ids, approachPoints, capture: Boolean(frames) });

  console.log(describe(browser));
  for (const result of results) console.log(result);
  assert.deepEqual(errors, [], `Chyby prohlížeče: ${errors.join(' | ')}`);
  assert.equal(results.length, ids.length);
  for (const result of results) {
    assert.ok(!result.error, `${result.id}: ${result.error}`);
    assert.equal(result.missingDeck, 0, `${result.id}: deckAt is missing along the bridge path`);
    assert.ok(result.maxJump <= 0.35, `${result.id}: vertical step ${result.maxJump} m`);
    assert.equal(result.swimming, false, `${result.id}: player entered the water`);
    assert.equal(result.ragdoll, false, `${result.id}: player fell`);
    assert.deepEqual(result.unfinished, [], `${result.id}: cesta tam a zpět nedokončena`);
  }
} finally {
  await browser.close();
}
