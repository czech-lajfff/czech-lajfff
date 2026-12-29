import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { clearWeather } from '../lib/fixed-scene.mjs';
import { setDrawing } from '../lib/drawing.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('/?quality=low', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page); await startGame(page, { buttonTimeout: 240000 }); await clearWeather(page);
  await setDrawing(page, false);
  const areas = [
    ['Staroměstské náměstí', 50.087, 14.421], ['Václavské náměstí', 50.082, 14.426],
    ['Karlův most', 50.0865, 14.4114], ['Kampa', 50.0845, 14.408],
    ['Letenské sady', 50.096, 14.416], ['ulice', 50.090, 14.432],
  ];
  let successes = 0, awayFromPaths = 0, longestPlanningMs = 0, worstPlanningMs = 0, excluded = 0;
  const allBatches = { bins: Array(1001).fill(0), count: 0, over2: 0, max: 0 };
  const allSteps = { bins: Array(1001).fill(0), count: 0, overHalf: 0, max: 0 };
  const percentile = (stats, p) => {
    const target = Math.ceil(stats.count * p); let count = 0;
    for (let i = 0; i < stats.bins.length; i++) { count += stats.bins[i]; if (count >= target) return i / 10; }
    return Infinity;
  };
  const merge = (total, part, excess) => {
    total.count += part.count; total[excess] += part[excess]; total.max = Math.max(total.max, part.max);
    part.bins.forEach((value, i) => { total.bins[i] += value; });
  };
  const selectedPoints = process.env.LAW_COVERAGE_POINTS?.split(',').map(Number);
  const selectedAreas = process.env.LAW_COVERAGE_AREA ? areas.filter(([label]) => label === process.env.LAW_COVERAGE_AREA) : areas;
  assert.ok(selectedAreas.length, 'neznámá oblast');
  for (const [label, lat, lon] of selectedAreas) {
    const [x, z] = toLocal(lat, lon);
    await page.evaluate(([x, z]) => { game.player.spawn(x, z, 0); }, [x, z]);
    await waitForSim(page, 15, 120_000);
    await page.waitForFunction(() => game.world.isAreaLoaded(game.player.pos.x, game.player.pos.z, 80) && game.world.measurementStatus(game.player.pos.x, game.player.pos.z, 500).ready, null, { timeout: 120000 }); // dlaždice ve workerech by braly procesor měření
    const area = await page.evaluate(async selectedPoints => {
      const { buildWalkGraphSteps } = await import('/src/sports/chaseLogic.ts');
      const { LocalGraphSearch } = await import('/src/law/localWalkSearch.ts');
      const { PatrolApproachPlan } = await import('/src/law/patrolApproachPlan.ts');
      const { CooperativeWalkSurface } = await import('/src/law/cooperativeSurface.ts');
      const p = game.player.pos, c = game.collision;
      const batches = { bins: new Uint32Array(1001), count: 0, over2: 0, max: 0 };
      const individual = { bins: new Uint32Array(1001), count: 0, overHalf: 0, max: 0 };
      const record = (stats, ms, threshold, property) => {
        stats.bins[Math.min(1000, Math.max(0, Math.ceil(ms * 10 - 1e-6)))]++; stats.count++; stats.max = Math.max(stats.max, ms);
        if (ms > threshold + 1e-7) stats[property]++;
      };
      const recordStep = ms => record(individual, ms, 0.5, 'overHalf');
      const atomic = { clearStep: 0, ground: 0, graphStep: 0, phases: {} };
      const onStep = (elapsed, phase) => { recordStep(elapsed); atomic.clearStep = Math.max(atomic.clearStep, elapsed); atomic.phases[phase] = Math.max(atomic.phases[phase] ?? 0, elapsed); };
      const surface = new CooperativeWalkSurface(c, onStep);
      const groundAt = surface.groundAt.bind(surface);
      surface.groundAt = (x, z, hint) => { const t = performance.now(), value = groundAt(x, z, hint), elapsed = performance.now() - t; recordStep(elapsed); atomic.ground = Math.max(atomic.ground, elapsed); return value; };
      let maxMs = 0;
      // Kontrola: stejně dlouhá stálá práce po každém snímku ukáže, kolik špiček dělá stroj.
      let sink = 0, units = 20000; const fixed = () => { for (let i = 0; i < units; i++) sink += Math.sqrt(i + sink % 7); };
      for (let i = 0; i < 50; i++) fixed();
      { const t = performance.now(); for (let i = 0; i < 100; i++) fixed(); units = Math.round(units * 0.5 / ((performance.now() - t) / 100)); }
      const noise = [];
      const maxima = { sources: 0, graph: 0, reachability: 0, approach: 0 };
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const run = async (advance, stage, activeSurface = surface) => {
        let value;
        do {
          const start = performance.now(); activeSurface.setDeadline(start + 0.5); value = advance(start + 0.5);
          const elapsed = performance.now() - start; maxMs = Math.max(maxMs, elapsed); maxima[stage] = Math.max(maxima[stage], elapsed);
          record(batches, elapsed, 2, 'over2');
          if (value === undefined) { await frame(); const t = performance.now(); fixed(); noise.push(performance.now() - t); }
        } while (value === undefined);
        return value;
      };
      const makeGraph = async radius => {
        const sourceSteps = game.peds.walkPathsNearSteps(p.x, p.z, radius);
        const paths = await run(deadline => { while (performance.now() < deadline) { const t = performance.now(), step = sourceSteps.next(); recordStep(performance.now() - t); if (step.done) return step.value; } }, 'sources');
        const steps = buildWalkGraphSteps(paths, (x, z, hint) => surface.groundAt(x, z, hint === 0 ? p.y : hint), (x, z, y) => surface.clearAt(x, z, y));
        const graph = await run(deadline => { while (performance.now() < deadline) { const t = performance.now(), step = steps.next(), elapsed = performance.now() - t; recordStep(elapsed); atomic.graphStep = Math.max(atomic.graphStep, elapsed); if (step.done) return step.value; } }, 'graph');
        return graph;
      };
      const graph = await makeGraph(100);
      let expandedGraph, visibleGraph, reachableIndex = 0;
      const candidates = [];
      let collisionExcluded = 0, unreachableExcluded = 0;
      for (let z = -24; z <= 24; z += 6) for (let x = -24; x <= 24; x += 6) {
        if (Math.hypot(x, z) > 30) continue;
        const ground = c.groundAt(p.x + x, p.z + z, p.y);
        if (ground.water || c.inside(p.x + x, p.z + z, ground.y + 0.45) || c.resolve(p.x + x, p.z + z, 0.3, ground.y).hit) { collisionExcluded++; continue; }
        candidates.push({ x: p.x + x, y: ground.y, z: p.z + z, offsetX: x, offsetZ: z });
      }
      // Deterministic spatial shuffle of a fixed grid, independent of graph geometry.
      const rank = point => (Math.imul(point.offsetX + 24, 73856093) ^ Math.imul(point.offsetZ + 24, 19349663)) >>> 0;
      candidates.sort((a, b) => rank(a) - rank(b) || a.offsetZ - b.offsetZ || a.offsetX - b.offsetX);
      const farCandidates = candidates.filter(point => graph.nodes.every(n => Math.hypot(n.x - point.x, n.z - point.z) > 5)).length;
      const results = [];
      for (const candidate of candidates) {
        const player = { x: candidate.x, y: candidate.y, z: candidate.z };
        const reachSurface = new CooperativeWalkSurface(c, onStep);
        const reachGround = reachSurface.groundAt.bind(reachSurface);
        reachSurface.groundAt = (x, z, hint) => { const t = performance.now(), value = reachGround(x, z, hint); recordStep(performance.now() - t); return value; };
        let local;
        const reachable = await run(deadline => { local ??= new LocalGraphSearch(player, graph.nodes, reachSurface); return local.advance(deadline); }, 'reachability', reachSurface);
        if (!reachable) { unreachableExcluded++; continue; }
        reachableIndex++;
        if (selectedPoints && !selectedPoints.includes(reachableIndex)) continue;
        const distance = graph.nodes.reduce((best, n) => Math.min(best, Math.hypot(n.x - player.x, n.z - player.z)), Infinity);
        let planner;
        let plan = await run(deadline => { planner ??= new PatrolApproachPlan(graph, player, player, { x: 1, z: 0 }, surface); return planner.advance(deadline); }, 'approach');
        if (!plan) {
          expandedGraph ??= await makeGraph(180);
          planner = undefined;
          plan = await run(deadline => { planner ??= new PatrolApproachPlan(expandedGraph, player, player, { x: 1, z: 0 }, surface); return planner.advance(deadline); }, 'approach');
        }
        if (!plan) {
          visibleGraph ??= await makeGraph(230);
          planner = undefined;
          plan = await run(deadline => { planner ??= new PatrolApproachPlan(visibleGraph, player, player, { x: 1, z: 0 }, surface, null, true); return planner.advance(deadline); }, 'approach');
        }
        results.push(plan ? { ok: true, distance, reason: `${plan.visibleFallback ? 'viditelný' : 'skrytý'} příchod ${plan.spawn.id}, graf ${plan.graphRoute.length}, místní cesta ${plan.localRoute.length}` }
          : { ok: false, distance, reason: `žádný dosažitelný příchod do 200 m trasy, x=${player.x.toFixed(2)}, z=${player.z.toFixed(2)}` });
        if (results.length === (selectedPoints?.length ?? 10)) break;
      }
      noise.sort((a, b) => a - b);
      return { noise: { p99: noise[Math.floor((noise.length - 1) * 0.99)], max: noise.at(-1), over2: noise.filter(t => t > 2).length }, results, collisionExcluded, unreachableExcluded, farCandidates, maxMs, maxima, atomic,
        batches: { ...batches, bins: Array.from(batches.bins) }, individual: { ...individual, bins: Array.from(individual.bins) } };
    }, selectedPoints);
    for (const [i, result] of area.results.entries()) {
      if (result.ok) successes++;
      if (result.distance > 5) awayFromPaths++;
      console.log(`${label} ${selectedPoints?.[i] ?? i + 1}: ${result.ok ? 'OK' : 'SELHÁNÍ'} — ${result.reason}; chodník ${result.distance.toFixed(1)} m`);
    }
    excluded += area.unreachableExcluded;
    merge(allBatches, area.batches, 'over2'); merge(allSteps, area.individual, 'overHalf');
    worstPlanningMs = Math.max(worstPlanningMs, area.maxMs);
    if (label === 'Staroměstské náměstí') longestPlanningMs = area.maxMs;
    console.log(`${label}: ${area.results.filter(r => r.ok).length}/${area.results.length}; kandidátů >5 m ${area.farCandidates}; vyřazeno ${area.unreachableExcluded} bez pěšího spojení s grafem, ${area.collisionExcluded} voda/kolize; dávky p50 ${percentile(area.batches, 0.5).toFixed(1)} ms, p99 ${percentile(area.batches, 0.99).toFixed(1)} ms, max ${area.maxMs.toFixed(1)} ms, nad 2 ms ${area.batches.over2}/${area.batches.count}; práce bez hlídky p99 ${area.noise.p99?.toFixed(1)} ms, max ${area.noise.max?.toFixed(1)} ms, nad 2 ms ${area.noise.over2}; jednotlivé kroky p50 ${percentile(area.individual, 0.5).toFixed(1)} ms, nad 0,5 ms ${area.individual.overHalf}/${area.individual.count}, max ${area.individual.max.toFixed(1)} ms; etapy ${JSON.stringify(area.maxima)}; kolize ${JSON.stringify(area.atomic)}`);
  }
  console.log(`Dosažitelných příchodů ${successes}/${selectedAreas.length * (selectedPoints?.length ?? 10)}; mimo chodník >5 m ${awayFromPaths}/${selectedAreas.length * (selectedPoints?.length ?? 10)}; vyřazeno bez pěšího spojení ${excluded}; nejdelší dávka Staroměstské náměstí ${longestPlanningMs.toFixed(1)} ms; celkové maximum ${worstPlanningMs.toFixed(1)} ms`);
  console.log(`Všechny oblasti: dávky p50 ${percentile(allBatches, 0.5).toFixed(1)} ms, p99 ${percentile(allBatches, 0.99).toFixed(1)} ms, max ${allBatches.max.toFixed(1)} ms, nad 2 ms ${allBatches.over2}/${allBatches.count}; měřené kroky zdrojů, grafu, terénu a kolizí p50 ${percentile(allSteps, 0.5).toFixed(1)} ms, nad 0,5 ms ${allSteps.overHalf}/${allSteps.count}, max ${allSteps.max.toFixed(1)} ms (součet zahrnuje i vnořené kroky).`);
  assert.deepEqual(errors, []); assert.equal(successes, selectedAreas.length * (selectedPoints?.length ?? 10), `dosažitelných míst ${successes}/${selectedAreas.length * (selectedPoints?.length ?? 10)}`); if (!process.env.LAW_COVERAGE_AREA) assert.ok(awayFromPaths >= 20, `míst dále než 5 m: ${awayFromPaths}/60`);
  if (!process.env.LAW_COVERAGE_AREA) assert.ok(allBatches.count > 0 && percentile(allBatches, 0.99) <= 2, `p99 plánovacích dávek: ${percentile(allBatches, 0.99).toFixed(1)} ms`);
  assert.ok(allSteps.count > 0 && percentile(allSteps, 0.5) <= 0.5, `medián jednotlivých kroků: ${percentile(allSteps, 0.5).toFixed(1)} ms`);
} finally { await browser.close(); }
