// Pronásledování na skutečných ulicích (#242): člověk běží po chodnících a hlídka za ním. Měří čas `ArrestPatrolScene.update`,
// nejdelší stání a průchod zdí. Krokuje jen hlídku bez kreslení, proto výsledek nezávisí na FPS.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page);
  await page.goto(new URL('/?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  await waitForSim(page, 3, Math.max(30_000, (3) * 6000));
  // dlaždice stavěné ve workerech by braly procesor měření
  await page.waitForFunction(() => game.world.measurementStatus(game.player.pos.x, game.player.pos.z, 500).ready, null, { timeout: 240000 });
  // Měření platí, jen když i stálá kontrolní práce bez hlídky (0,3 ms) běží klidně. O opakování rozhoduje jen ona,
  // nikdy čas hlídky; bez klidného běhu test neprojde.
  const QUIET = 1, TRIES = 8;
  const measure = speed => page.evaluate(async speed => {
      const { buildWalkGraph, chooseWalkDestination, nearestWalkNode, walkRoute } = await import('/src/sports/chaseLogic.ts');
      const g = game, patrol = g.arrestPatrol, player = g.player.pos, dt = 1 / 60;
      const home = { x: player.x, y: player.y, z: player.z }, speedOf = Object.getOwnPropertyDescriptor(g.player, 'speed');
      const kept = [patrol.onCaught, patrol.onEvaded, g.wanted.state];
      const graph = buildWalkGraph(g.peds.walkPathsNear(home.x, home.z, 260), (x, z, hint) => g.collision.groundAt(x, z, hint || home.y),
        (x, z, y) => !g.collision.inside(x, z, y + 0.45) && !g.collision.resolve(x, z, 0.3, y).hit);
      let seed = 7; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      patrol.onCaught = () => false; patrol.onEvaded = () => {};
      g.settings.streetFights = true;
      Object.defineProperty(g.player, 'speed', { configurable: true, value: speed });
      let at = nearestWalkNode(graph, home, 60), route = [], cursor = 0;
      if (at === null) return { reason: 'u startu není chodník' };
      // Rozkreslené snímky softwarového WebGL by braly procesor měření, nejdřív je nech doběhnout.
      g.renderer.getContext().finish();
      // Kontrola: stálá práce bez hlídky. Její dlouhé kroky dělá stroj, ne kód.
      let sink = 0; const fixed = n => { for (let i = 0; i < n; i++) sink += Math.sqrt(i + sink % 7); };
      let units = 20000; for (let i = 0; i < 50; i++) fixed(units);
      { const t = performance.now(); for (let i = 0; i < 100; i++) fixed(units); units = Math.round(units * 0.3 / ((performance.now() - t) / 100)); }
      const times = [], gaps = [], slow = {}, noise = []; let frames = 0, still = 0, longest = 0, inside = 0, runs = 0, travelled = 0, was = null, waited = 0, longestWait = 0;
      try {
        for (let i = 0; i < 60 * 150; i++) {
          if (cursor >= route.length) {
            const to = chooseWalkDestination(graph, at, random, 60, 220);
            if (to === null) return { reason: 'graf nemá cíl' };
            route = walkRoute(graph, at, to); cursor = 0; at = to;
          }
          const n = graph.nodes[route[cursor]], dx = n.x - player.x, dz = n.z - player.z, d = Math.hypot(dx, dz), s = Math.min(d, speed * dt);
          if (d > 0.001) {
            player.x += dx / d * s; player.z += dz / d * s;
            const cam = g.camera.position; cam.set(player.x - dx / d * 4, player.y + 2, player.z - dz / d * 4);
            g.camera.lookAt(player.x, player.y + 1, player.z); g.camera.updateMatrixWorld();
          }
          player.y = n.y;
          if (d - s < 0.01) cursor++;
          g.wanted.restore({ level: 4, watched: true, lastObservedAt: g.time.abs, lastUpdatedAt: g.time.abs, nextDecayAt: g.time.abs + 600, incidentRole: 'initiator', kind: 'brawl', incidentIds: ['chase'] }, g.time.abs);
          const work = ['graphSourceSteps', 'graphSteps', 'approachPlan', 'replan', 'relocationPlan'].filter(k => patrol[k]), had = !!patrol.avatar;
          const t = performance.now(); patrol.update(dt); const took = performance.now() - t; times.push(took);
          if (took > 4) { const k = (!had && patrol.avatar ? ['vznik postav'] : work).join('+') || 'chůze'; slow[k] = (slow[k] ?? 0) + 1; }
          if (i % 2) { const s0 = performance.now(); fixed(units); noise.push(performance.now() - s0); }
          const officer = g.scene.getObjectByName('arrest-patrol');
          if (!officer) { was = null; still = 0; longestWait = Math.max(longestWait, ++waited); continue; }
          waited = 0;
          if (!was) runs++;
          const p = officer.position, gap = Math.hypot(p.x - player.x, p.z - player.z);
          frames++; gaps.push(gap);
          if (g.collision.inside(p.x, p.z, p.y + 0.45)) inside++;
          const moved = was ? Math.hypot(p.x - was.x, p.z - was.z) : 1;
          travelled += was ? moved : 0;
          still = moved < 1e-4 && gap > 2 ? still + 1 : 0; longest = Math.max(longest, still);
          was = { x: p.x, z: p.z };
        }
      } finally {
        [patrol.onCaught, patrol.onEvaded] = kept;
        if (speedOf) Object.defineProperty(g.player, 'speed', speedOf); else delete g.player.speed;
        g.wanted.clear(); Object.assign(player, home);
      }
      const q = (a, f) => a.length ? +a.sort((x, y) => x - y)[Math.floor((a.length - 1) * f)].toFixed(2) : null;
      return { speed, frames, runs, longestWait: Math.round(longestWait / 60), metres: Math.round(travelled), longest, inside, gapMedian: q(gaps, 0.5), p50: q(times, 0.5), p99: q(times, 0.99), max: q(times, 1), slow, noise: { p50: q(noise, 0.5), p99: q(noise, 0.99), max: q(noise, 1) } };
    }, speed);
  for (const speed of [3, 5]) {
    let r;
    for (let i = 1; i <= TRIES; i++) {
      r = await measure(speed);
      console.log(JSON.stringify(r));
      // chování musí být správné v každém pokusu, i v tom, který se kvůli šumu na čas nepočítá
      assert.ok(!r.reason, r.reason);
      assert.ok(r.frames > 600, 'hlídka musí většinu pokusu existovat');
      assert.equal(r.inside, 0, 'hlídka nesmí projít domem');
      assert.ok(r.longest <= 90, `hlídka stála ${r.longest} snímků`);
      if (r.noise.p99 <= QUIET) break;
      console.log(`pokus ${i}/${TRIES} neplatí: kontrolní práce má p99 ${r.noise.p99} ms`);
      await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
      await page.waitForTimeout(5000);
    }
    assert.ok(r.noise.p99 <= QUIET, `stroj je příliš vytížený, čas kroku nejde změřit (kontrola p99 ${r.noise.p99} ms)`);
    assert.ok(r.p99 <= 2, `p99 kroku hlídky ${r.p99} ms`);
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
