// Svozový vůz na úzkém dvousměrném úseku: AI při volném protisměru vybočí, mine a vrátí se do pravého pruhu.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout: 180000, ready: false });
  await page.waitForFunction(() => window.game?.roads.graph && window.game.canTravel, null, { timeout: 180000 });
  await checkRenderer(page);
  const result = await page.evaluate(async () => {
    const g = window.game;
    g.setPaused(false); g.hud.closeDialog(); g.phone.toggle(false); g.maps.toggleBig(false);
    g.time.paused = true; g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600;
    g.player.spawn(950, 1000);
    await g.waitSim(2);
    // Úsek se hledá jen v načtených dlaždicích: počkej na celé okolí (na pomalém stroji trvá déle než 2 s).
    for (let i = 0; i < 240 && g.world.missingAround(g.player.pos.x, g.player.pos.z).missing; i++)
      await new Promise(resolve => setTimeout(resolve, 500));
    g.waste.district = 'vinohrady';
    if (!g.waste.start(false)) throw Error('Nelze vytvořit svozový vůz pro zkoušku provozu');
    const truck = g.waste.shift.truck;
    const graph = g.roads.graph, traffic = g.roads.traffic;
    const { EDGE, WAY } = await import('/src/data/roadCodec.mjs');
    const { CAR_SPECS } = await import('/src/vehicles/carSpecs.ts');
    const loaded = (x, z) => g.world.tiles.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`);
    const counts = { total: 0, twoWay: 0, notRail: 0, width: 0, length: 0, near: 0, loaded: 0, clear: 0 };
    let chosen = null;
    for (let e = 0; e < graph.d.edges.len.length; e++) {
      counts.total++;
      const way = graph.d.edges.way[e], flags = graph.d.edges.flags[e], wayFlags = graph.d.ways.flags[way];
      if ((flags & (EDGE.CAR_F | EDGE.CAR_B)) !== (EDGE.CAR_F | EDGE.CAR_B) || (flags & EDGE.BRIDGE)) continue;
      counts.twoWay++;
      if (wayFlags & WAY.TRAM) continue;
      counts.notRail++;
      if (graph.d.ways.lanes[way] !== 2 || graph.d.ways.w[way] < 5.6) continue;
      counts.width++;
      if (graph.d.edges.len[e] < 80) continue;
      counts.length++;
      const len = graph.d.edges.len[e], truckS = len - 35, carS = truckS - 28;
      const at = graph.pointAt(e, truckS), behind = graph.pointAt(e, carS);
      if (Math.hypot(at.x - g.player.pos.x, at.z - g.player.pos.z) > 500) continue;
      counts.near++;
      if (!loaded(at.x, at.z) || !loaded(behind.x, behind.z)) continue;
      counts.loaded++;
      const end = graph.d.edges.b[e];
      if (!loaded(graph.d.nodes.x[end], graph.d.nodes.z[end]) || traffic.carDegree[end] < 2) continue;
      if (traffic.stopsByEdge.get(e)?.length || traffic.crossings?.byEdge.get(e)?.length) continue;
      counts.clear++;
      if (traffic.carDegree[end] >= 3 && len - carS < 55) continue;
      chosen = { edge: e, len, truckS, carS, at, behind };
      break;
    }
    if (!chosen) throw Error('V načteném okolí není vhodný volný dvousměrný úsek: ' + JSON.stringify(counts));

    const { edge, len, truckS, carS, at, behind } = chosen;
    const truckLat = graph.d.ways.w[graph.d.edges.way[edge]] / 4;
    const truckX = at.x - truckLat * Math.cos(at.h), truckZ = at.z + truckLat * Math.sin(at.h);
    truck.pos.set(truckX, g.collision.groundAt(truckX, truckZ, -Infinity).y, truckZ);
    truck.heading = at.h; truck.speed = 0; truck.occupied = false;
    truck.model.root.position.copy(truck.pos); truck.model.root.rotation.set(0, at.h, 0, 'YXZ');
    // Ostatní zdroje provozu se vypínají jen v této izolované browser fixture.
    g.vehicles.vehicles.splice(0, g.vehicles.vehicles.length, truck);
    traffic.cars.length = 0; traffic.maxCars = 0; traffic.t = 100;
    traffic.trams = () => [];
    const car = traffic.makeCar(graph, CAR_SPECS.car, edge, true, carS, 2, 0, '#556b7c', 0.95);
    car.y = g.collision.groundAt(car.x, car.z, 1e9).y;
    g.player.spawn(behind.x - 80 * Math.sin(behind.h), behind.z - 80 * Math.cos(behind.h), behind.h);
    traffic.update(0.1);
    const started = car.wastePassId === truck.model.root.uuid;
    for (let i = 1; i < 161; i++) traffic.update(0.1);
    const passed = started && car.wastePassId === null && Math.abs(car.wastePassOffset) < 0.15 &&
      (car.edge !== edge || car.s > truckS + truck.carSpec.length / 2);
    const state = { started, passed, gap: Math.round(truckS - carS), road: Math.round(len), offset: +car.wastePassOffset.toFixed(2),
      blink: car.blink, remaining: Math.round(graph.d.edges.len[edge] - car.s), speed: +car.v.toFixed(2), wait: +car.wait.toFixed(1),
      passId: car.wastePassId, position: +car.s.toFixed(1), truckS, hold: car.hold, route: car.route.length,
      waitingForTile: car.waitingForTile, boxBy: car.boxBy, edge: car.edge, crashes: traffic.stats.crashes };
    g.waste.act('ap:waste:end');
    g.hud.closeDialog();
    return state;
  });
  assert.equal(result.started, true, 'AI nevybočila do protisměru po ověření rozhledu: ' + JSON.stringify(result));
  assert.equal(result.passed, true, 'AI neprojela kolem vozu nebo se nevrátila do svého jízdního pruhu: ' + JSON.stringify(result));
  assert.deepEqual(errors, []);
  console.log('Svozový vůz: bezpečné objetí a návrat do pruhu', result);
} finally {
  await browser.close();
}
