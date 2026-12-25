// Tři stanoviště svozu v Holešovicích. Po vyjetí posun vozu i chodce řeší hra se zapnutými kolizemi.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const expected = ['2351.3:-1908.8', '2348.4:-2032.1', '2290.6:-2091.3'];
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout: 60_000 * T });
  await page.waitForFunction(() => window.game?.roads.graph && window.game.canTravel, null, { timeout: 60_000 * T });
  await checkRenderer(page);

  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 96, true);
    g.roads.traffic.enabled = false;
    g.player.spawn(2351, -1889, Math.PI);
  });
  await page.waitForFunction(() => {
    const g = window.game;
    return g.world.isAreaLoaded(2344, -1990, 320) && g.world.pendingApply === 0;
  }, null, { timeout: 55_000 * T });

  await page.evaluate(() => window.game.phone.toggle(true));
  await page.click('#phone [data-a="waste"]');
  await page.click('#phone [data-a="ap:waste:area:holesovice"]');
  await page.click('#phone [data-a="ap:waste:verified"]');
  const preparation = await page.evaluate((ids) => {
    const g = window.game, s = g.waste.shift;
    g.phone.toggle(false);
    if (!s) throw Error('Ověřený okruh se v telefonu nespustil');
    const furniture = ids.map(id => {
      const [x, z] = id.split(':').map(Number);
      let count = 0;
      g.furniture.forEachNear(x, z, 1, (kind, fx, fz) => {
        if (kind === 'recycling' && Math.hypot(fx - x, fz - z) < .15) count++;
      });
      return count;
    });
    return { furniture, route: s.route.map(s => s.id), money: g.economy.money };
  }, expected);
  assert.deepEqual(preparation.route, expected);
  assert.deepEqual(preparation.furniture, [1, 1, 1]);

  for (const id of expected) {
    const driven = await page.evaluate(() => {
      const g = window.game, { graph } = g.roads, vm = g.vehicles;
      const s = g.waste.shift, v = s.truck, station = s.route[s.index];
      vm.enter(v);
      if (vm.current !== v) throw Error('Nelze nastoupit do svozového vozu');
      const from = graph.nearest(v.pos.x, v.pos.z, 'car', 4);
      const route = from && graph.route(from, station.drive, 'car');
      if (!route || route.steps.some(({ edge, forward }) => !graph.allowed(edge, forward, 'car'))) throw Error('Nepovolená trasa');
      const centerline = route.points;
      const points = [...centerline];
      // V U Uranie sledujeme pravou polovinu vozovky.
      const wayAt = (edge) => graph.d.edges.way[edge];
      for (let i = 2; i + 2 < centerline.length; i += 2) {
        const e = graph.nearest(centerline[i], centerline[i + 1], 'car', .25,
          edge => graph.d.names[graph.d.ways.name[wayAt(edge)]] === 'U Uranie');
        if (!e) continue;
        const dx = centerline[i + 2] - centerline[i - 2], dz = centerline[i + 3] - centerline[i - 1];
        const length = Math.hypot(dx, dz);
        if (length < .1) continue;
        const scale = Math.min(1.6, graph.d.ways.w[wayAt(e.edge)] / 4) / length;
        points[i] -= dz * scale;
        points[i + 1] += dx * scale;
      }
      const resolve = g.collision.resolve.bind(g.collision);
      let hits = 0, travelled = 0, next = 2;
      g.collision.resolve = (...args) => {
        const result = resolve(...args);
        if (result.hit) hits++;
        return result;
      };
      const tick = () => {
        const { x, z } = v.pos;
        vm.drive(v, .035);
        travelled += Math.hypot(v.pos.x - x, v.pos.z - z);
      };
      try {
        for (let frame = 0; frame < 4500 && next < points.length && vm.current === v; frame++) {
          const dx = points[next] - v.pos.x, dz = points[next + 1] - v.pos.z;
          const tolerance = next === points.length - 2 ? 1.15 : .24;
          if (Math.hypot(dx, dz) <= tolerance) {
            next += 2;
            continue;
          }
          // Skript vybírá směr po grafu; rychlost, poloha a střety procházejí běžnou fyzikou vozu.
          v.heading = Math.atan2(dx, dz);
          g.input.setVirtual('KeyW', v.speed < 3.4 ? 1 : 0);
          tick();
        }
        g.input.setVirtual('KeyW', 0);
        g.input.setVirtual('Space', 1);
        for (let i = 0; i < 36 && v.speed > .06; i++) tick();
      } finally {
        g.input.setVirtual('KeyW', 0);
        g.input.setVirtual('Space', 0);
        delete g.collision.resolve;
      }
      const remaining = Math.hypot(v.pos.x - station.drive.x, v.pos.z - station.drive.z);
      g.waste.update(.02);
      const phase = s.phase;
      vm.tryExit();
      return { hits, travelled, remaining, graphLength: route.length, arrived: next === points.length,
        parked: vm.current === null && phase === 'pickup', x: v.pos.x, z: v.pos.z };
    });
    assert.ok(driven.arrived && driven.parked && driven.remaining < 1.3 && driven.hits === 0, JSON.stringify({ id, ...driven }));
    assert.ok(driven.travelled >= driven.graphLength * .9, JSON.stringify({ id, ...driven }));

    const worked = await page.evaluate(async () => {
      const g = window.game, job = g.waste, s = job.shift, v = s.truck, p = g.player;
      const stop = s.route[s.index];
      const walk = ({ x, z }, range = .55) => {
        g.input.setVirtual('KeyW', 1);
        try {
          for (let i = 0; i < 240; i++) {
            const dx = x - p.pos.x, dz = z - p.pos.z;
            if (Math.hypot(dx, dz) < range) return;
            p.update(.035, Math.atan2(dx, dz));
          }
        } finally { g.input.setVirtual('KeyW', 0); }
        throw Error('Neprůchozí pěší přístup ' + JSON.stringify({ at: stop.id, target: { x, z }, x: p.pos.x, z: p.pos.z }));
      };
      const use = () => {
        g.offers.length = 0;
        job.update(.02);
        const e = g.offers.find(o => o.key === 'KeyE');
        if (!e) throw Error('Chybí interakce ' + s.phase);
        e.action();
      };
      walk(stop);
      use();
      walk({ x: v.pos.x - 3.5 * Math.sin(v.heading), z: v.pos.z - 3.5 * Math.cos(v.heading) });
      use();
      const { BIN_TIP_SECONDS } = await import('/src/activities/wasteLogic.ts');
      g.input.setVirtual('KeyE', 1);
      try { job.update(BIN_TIP_SECONDS); } finally { g.input.setVirtual('KeyE', 0); }
      walk(stop);
      use();
      return s.index;
    });
    assert.equal(worked, expected.indexOf(id) + 1);
    console.log(id, JSON.stringify(driven));
  }
  const done = await page.evaluate(money => {
    const g = window.game;
    return { done: g.waste.shift === null, pay: g.economy.money - money };
  }, preparation.money);
  assert.deepEqual(done, { done: true, pay: 135 });

  const failure = await page.evaluate(() => {
    const g = window.game, graph = g.roads.graph;
    g.player.spawn(2351, -1889);
    const nearest = graph.nearest.bind(graph);
    // Simulace situace, kdy po obnově grafu chybí potvrzená hrana k jedné nádobě.
    graph.nearest = (x, z, ...args) => Math.abs(x - 2344.55) < .01 && Math.abs(z + 2032.04) < .01 ? null : nearest(x, z, ...args);
    try { return { result: g.waste.start(false, true), shift: g.waste.shift }; }
    finally { delete graph.nearest; }
  });
  assert.deepEqual(failure, { result: false, shift: null });
  assert.deepEqual(errors, []);
  console.log('✓ tři průjezdy a pěší obsluha, bez duplicit a bez startu neúplného okruhu');
} finally { await b.close(); }
