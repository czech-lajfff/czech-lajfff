// Dvě jízdy po navigaci na elektrokole. --reference načte stejnou zkoušku a kamery na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const reference = process.argv.includes('--reference');
const routes = [
  { name: 'A30 → A1, nábřeží Kapitána Jaroše', start: [811, -1046], end: [762, -981.5], via: [173673964, 904412726, 482520315], camera: [812, -1033], look: [790, -1008] },
  { name: 'BŘ-LE, Parléřova → Hládkov', start: [-2440, -29.7], end: [-2483.8, -168], via: [32843345, 27581838, 1193253234], camera: [-2458, -20], look: [-2481, -65] },
];
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 680 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60_000 * T });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 * T });
  await until(() => window.game.started && window.game.roads.graph);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 12.5 * 3600; g.time.paused = true;
    g.roads.nav.voice = false;
  });

  const control = await page.evaluate(() => {
    const graph = window.game.roads.graph, { d } = graph;
    const way = e => d.ways.id[d.edges.way[e]];
    const edges = id => Array.from(d.edges.way).flatMap((_, e) => way(e) === id ? [e] : []);
    const directions = (id, mode) => edges(id).map(e => [graph.allowed(e, true, mode), graph.allowed(e, false, mode)]);
    const h = graph.routeXZ(-2483.8, -167, -2491.4, -74.4, 'bike', 10);
    const n = graph.routeXZ(-515, 337, -346, 361, 'bike', 10);
    return {
      hl: directions(27581838, 'bike'),
      cross: directions(904412726, 'bike'),
      parle: directions(32843345, 'bike'),
      parleCar: directions(32843345, 'car'),
      reverse: h && { length: h.length, ways: h.steps.map(s => way(s.edge)) },
      napr: n && { length: n.length, cost: n.time, onNapr: n.steps.filter(s => [4641177, 1545678851].includes(way(s.edge))).map(s => s.forward) },
      proposal: graph.nearest(1605.1, 2265.4, 'bike', 30),
    };
  });
  assert.ok(control.hl.length && control.hl.every(([f, b]) => f && b === reference), 'Jednosměrný pás u Hládkova');
  assert.ok(control.cross.length && control.cross.every(([f, b]) => f && b === reference), 'Jednosměrný přejezd pod Dukelských hrdinů');
  assert.ok(control.parle.length && control.parle.every(([f, b]) => f && b), 'Parléřova zůstává pro kola obousměrná');
  assert.ok(control.parleCar.every(([f, b]) => f && !b));
  assert.ok(control.reverse && control.reverse.ways.includes(27581838) === reference, 'Na opačný směr použije západní pás');
  assert.ok(control.napr?.onNapr.length && control.napr.onNapr.every(f => f === reference), 'Náprstkova respektuje oneway:bicycle=-1');
  assert.equal(control.proposal, null, 'Navrhovaný úsek A23 nemá sjízdnou hranu do 30 m');
  console.log('Směry a návrh', JSON.stringify(control));

  for (const route of routes) {
    await page.evaluate(({ start: [x, z], end: [tx, tz], name }) => {
      const g = window.game, v = g.vehicles;
      const bike = v.current ?? v.vehicles.find(v => v.kind === 'ebike' && !v.occupied);
      if (!bike) throw new Error('Elektrokolo není k dispozici');
      const y = g.collision.groundAt(x, z, Infinity).y;
      bike.pos.set(x, y, z);
      bike.speed = 0;
      if (v.current !== bike) {
        g.player.spawn(x, z);
        v.enter(bike);
      }
      g.player.pos.copy(bike.pos);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
      g.maps.waypoint = { x: tx, z: tz, label: name, keep: true };
    }, route);
    await until(({ start: [x, z], end: [tx, tz] }) => {
      const g = window.game, r = g.roads.nav.route;
      return g.vehicles.current?.kind === 'ebike' && r?.mode === 'bike'
        && Math.hypot(r.points.at(-2) - tx, r.points.at(-1) - tz) < 1
        && g.world.isAreaLoaded(x, z, 400) && g.world.pendingApply === 0 && g.world.lodDone && !g.terrain.uploading;
    }, route);
    const { points, length, ways, legal } = await page.evaluate(() => {
      const { nav, graph } = window.game.roads, { points, length, steps } = nav.route, { d } = graph;
      return { points, length, ways: steps.map(s => d.ways.id[d.edges.way[s.edge]]), legal: steps.every(s => graph.allowed(s.edge, s.forward, 'bike')) };
    });
    assert.ok(legal && route.via.every(id => ways.includes(id)), route.name + ': ' + ways);

    const stats = await page.evaluate(({ camera: [x, z], look: [tx, tz] }) => {
      const g = window.game, { renderer, scene } = g;
      const camera = g.camera.clone(), y = g.collision.groundAt(x, z, Infinity).y + 3;
      camera.position.set(x, y, z);
      camera.lookAt(tx, y - 2, tz);
      const roads = g.roads.meshes.group, line = g.roads.nav.line;
      const shadows = renderer.shadowMap.autoUpdate, roadOn = roads.visible, lineOn = line.visible;
      const render = () => { renderer.render(scene, camera); return [renderer.info.render.calls, renderer.info.render.triangles]; };
      const diff = (from, to) => from.map((n, i) => n - to[i]);
      try {
        renderer.shadowMap.autoUpdate = false;
        const total = render();
        line.visible = false;
        const noLine = render();
        roads.visible = false;
        return { total, nav: diff(total, noLine), road: diff(noLine, render()) };
      } finally {
        renderer.shadowMap.autoUpdate = shadows;
        roads.visible = roadOn;
        line.visible = lineOn;
      }
    }, route);
    assert.ok(stats.road[0] > 0 && stats.nav[0] === 1, JSON.stringify(stats));

    const arrival = await page.evaluate(({ points, end: [tx, tz] }) => {
      const g = window.game, vm = g.vehicles, bike = vm.current;
      let next = 2;
      g.input.setVirtual('KeyW', 1);
      try {
        // Po úvodním umístění mění skript pouze směr řídítek a vstup. Posun a kolize řeší jízda hry.
        for (let i = 0; i < 4000 && next < points.length && vm.current === bike; i++) {
          const dx = points[next] - bike.pos.x, dz = points[next + 1] - bike.pos.z;
          if (Math.hypot(dx, dz) < .32) { next += 2; continue; }
          bike.heading = Math.atan2(dx, dz);
          vm.drive(bike, .025);
        }
      } finally { g.input.setVirtual('KeyW', 0); }
      return { distance: Math.hypot(bike.pos.x - tx, bike.pos.z - tz), onBike: vm.current === bike, visited: next / 2, total: points.length / 2, x: bike.pos.x, z: bike.pos.z };
    }, { points, end: route.end });
    assert.ok(arrival.onBike && arrival.visited === arrival.total && arrival.distance < 1.2, route.name + ': ' + JSON.stringify(arrival));
    await until(target => window.game.roads.nav.progress >= target - 3, length);
    console.log(route.name, JSON.stringify({ length, arrival, stats }));
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
