// Collision-enabled approach from 60 m ahead of each of the ten rendered portal faces.
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 });
  await page.waitForFunction(() => window.game?.roads.graph?.d.tunnels?.size, null, { timeout: 90_000 });
  const portals = await page.evaluate(() => {
    const game = window.game, graph = game.roads.graph, { d } = graph;
    game.roads.traffic.enabled = false;
    const passable = edge => !d.tunnels.has(edge) && !!(d.edges.flags[edge] & 3);
    const output = [];
    for (const bore of game.vehicles.bores) {
      const edges = [...d.tunnels].filter(([, span]) => span.tube === bore.id).sort((a, b) => a[1].s0 - b[1].s0);
      for (const end of [0, 1]) {
        const axis = end ? [...bore.axis].reverse() : bore.axis;
        const edge = (end ? edges.at(-1) : edges[0])[0];
        let node = end ? d.edges.b[edge] : d.edges.a[edge];
        // Zářez může začínat už před ústím: osa pak má navíc `lead` metrů povrchové hrany.
        const mouth = { x: d.nodes.x[node], z: d.nodes.z[node] };
        let lead = 0;
        for (let i = 1, walked = 0, best = Math.hypot(axis[0].x - mouth.x, axis[0].z - mouth.z); i < axis.length && walked < 60; i++) {
          walked += Math.hypot(axis[i].x - axis[i - 1].x, axis[i].z - axis[i - 1].z);
          const away = Math.hypot(axis[i].x - mouth.x, axis[i].z - mouth.z);
          if (away < best) { best = away; lead = walked; }
        }
        const surface = [mouth], used = [];
        let dx = axis[0].x - axis[1].x, dz = axis[0].z - axis[1].z, length = 0;
        while (length < 65 + lead) {
          const candidates = new Map();
          for (let i = graph.adjStart[node]; i < graph.adjStart[node + 1]; i++) {
            const e = graph.adjEdge[i];
            if (!passable(e) || used.includes(e)) continue;
            const forward = d.edges.a[e] === node, points = graph.edgePoints(e);
            const p = [];
            for (let j = 0; j < points.length; j += 2) p.push({ x: points[j], z: points[j + 1] });
            if (!forward) p.reverse();
            const p1 = p.find(q => Math.hypot(q.x - p[0].x, q.z - p[0].z) > 0.02);
            // Publikovaný graf může mezi patry vložit spojku se stejnými souřadnicemi.
            const ex = p1 ? p1.x - p[0].x : dx, ez = p1 ? p1.z - p[0].z : dz;
            const direction = (dx * ex + dz * ez) / (Math.hypot(dx, dz) * Math.hypot(ex, ez));
            candidates.set(e, { p, direction, next: forward ? d.edges.b[e] : d.edges.a[e] });
          }
          const candidate = [...candidates].sort((a, b) => b[1].direction - a[1].direction)[0];
          if (!candidate) throw Error(`Chybí povrchové napojení ${bore.id}/${end} po ${length.toFixed(1)} m.`);
          const [e, { p, next }] = candidate;
          used.push(e);
          node = next;
          surface.push(...p.slice(1));
          const last = p.at(-1), previous = p.at(-2);
          if (graph.d.edges.len[e] > 0.02) { dx = last.x - previous.x; dz = last.z - previous.z; }
          length += d.edges.len[e];
        }
        let s = lead;
        const points = [{ ...axis[0], s: 0 }];
        for (let i = 1; i < surface.length; i++) {
          const p = surface[i], prev = surface[i - 1];
          s -= Math.hypot(p.x - prev.x, p.z - prev.z);
          if (s < 0 && points.at(-1).s - s >= 0.01) points.push({ ...p, s });
        }
        points.reverse();
        s = 0;
        for (let i = 1; i < axis.length && s < bore.portalInsets[end] + 30; i++) {
          const p = axis[i], prev = axis[i - 1];
          s += Math.hypot(p.x - prev.x, p.z - prev.z);
          if (s - points.at(-1).s >= 0.01) points.push({ ...p, s });
        }
        const start = bore.portalInsets[end] - 60;
        const j = points.findIndex(p => p.s >= start);
        const a = points[j - 1], b = points[j], t = (start - a.s) / (b.s - a.s);
        output.push({ id: bore.id, end, face: bore.portalInsets[end], points, from: {
          x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: start,
        }, connections: used.slice(0, 2), approach: used, mouth: axis[0] });
      }
    }

    const edges = new Set(output.flatMap(p => graph.edgesNear(p.from.x, p.from.z, 190, passable)));
    const offenders = [];
    // Vlastní nájezd vede zářezem vždy a projede ho auto níže. Ostatní silnice v něm nesmějí mít schod (díra ve vozovce).
    for (const edge of edges) {
      if (output.some(p => p.approach.includes(edge))) continue;
      // Nábřeží u Letenského tunelu má schod 0,9 m i bez zářezů okruhu (stejné výšky jako dřív); větší už je chyba.
      const limit = d.ways.id[d.edges.way[edge]] === 95623567 ? 1 : 0.35;
      let last;
      graph.forEachSeg(edge, (x, z, bx, bz) => {
        const steps = Math.ceil(Math.hypot(bx - x, bz - z) / 0.25);
        for (let i = 0; i <= steps; i++) {
          const u = steps ? i / steps : 0;
          const px = x + (bx - x) * u, pz = z + (bz - z) * u;
          const y = game.collision.groundAt(px, pz, last === undefined ? undefined : last + 1).y, step = last === undefined ? 0 : y - last;
          last = y;
          if (Math.abs(step) <= limit || !game.terrain.isPortalCut(px, pz)) continue;
          if (output.some(p => Math.hypot(px - p.mouth.x, pz - p.mouth.z) <= 2)) continue;
          offenders.push({ edge, way: d.ways.id[d.edges.way[edge]], x: +px.toFixed(1), z: +pz.toFixed(1), step: +step.toFixed(2) });
          break;
        }
      });
    }
    return { output, offenders };
  });
  assert.equal(portals.output.length, 10);
  assert.deepEqual(portals.offenders, [], `Schod ve vozovce v zářezu: ${JSON.stringify(portals.offenders)}`);
  const selected = process.env.TUNNEL_ONLY?.split(",");
  const failures = [];
  for (const portal of portals.output) {
    if (selected && !selected.includes(`${portal.id}/${portal.end}`)) continue;
    await page.evaluate(({ x, z }) => window.game.player.spawn(x, z), portal.from);
    await page.waitForFunction(({ x, z }) => {
      const game = window.game;
      return !game.world.missingAround(x, z).missing && !game.world.pendingApply && !game.terrain.uploading;
    }, portal.from, { timeout: 90_000 });
    const result = await page.evaluate(async ({ id, end, face, from, points, approach }) => {
      const game = window.game, vm = game.vehicles;
      const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
      const bore = vm.bores.find(b => b.id === id);
      const at = s => {
        const i = points.findIndex(point => point.s >= s), a = points[i - 1], b = points[i];
        const t = (s - a.s) / (b.s - a.s);
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      };
      const target = at(from.s + 1);
      const car = new Vehicle('car', from.x, from.z, Math.atan2(target.x - from.x, target.z - from.z), '#777777');
      car.paid = true;
      vm.addVehicle(car);
      vm.enter(car);
      car.pos.y = game.collision.groundAt(from.x, from.z).y;
      let s = from.s, maxError = 0, building, stopped = 0;
      for (let i = 0; i < 1200 && s < face + 20; i++) {
        const next = at(s + 2);
        car.heading = Math.atan2(next.x - car.pos.x, next.z - car.pos.z);
        car.speed = 8;
        const x = car.pos.x, z = car.pos.z;
        vm.drive(car, 1 / 60);
        const moved = Math.hypot(car.pos.x - x, car.pos.z - z);
        s += moved;
        stopped = moved < 0.01 ? stopped + 1 : 0;
        if (stopped > 60) break;
        const expected = at(Math.min(s, face + 21));
        maxError = Math.max(maxError, Math.hypot(car.pos.x - expected.x, car.pos.z - expected.z));
        if (game.collision.inside(car.pos.x, car.pos.z, car.pos.y + 0.1, 120)) {
          building = { x: car.pos.x, z: car.pos.z, y: car.pos.y, s };
          break;
        }
      }
      const entered = car.bore === bore;
      let blocked;
      if (s < face + 20) {
        const { x, y, z } = car.pos;
        const target = at(s + 2);
        const collision = game.collision;
        const graph = game.roads.graph;
        blocked = {
          x, y, z, s, from, target,
          nextGround: collision.groundAt(target.x, target.z, y),
          segments: collision.vehicleSegmentsNear(x, z, 3, y, 2).slice(0, 8),
          approach: approach.map(edge => graph.d.ways.id[graph.d.edges.way[edge]]),
        };
      }
      car.speed = 0;
      vm.tryExit();
      vm.removeVehicle(car);
      return { id, end, distance: s - from.s, maxError, entered, building, blocked };
    }, portal);
    console.log(JSON.stringify(result));
    if (!result.entered || result.distance < 79.9 || result.maxError >= 2 || result.building) failures.push(result);
  }
  const meshes = await page.evaluate(() => window.game.roads.tunnelModels.map(({ mesh }) => ({
    name: mesh.name,
    triangles: mesh.geometry.index.count / 3,
    materials: Array.isArray(mesh.material) ? mesh.material.length : 1,
  })));
  console.log('Tunelové meshe:', meshes);
  assert.ok(meshes.every(mesh => mesh.triangles < 8000 && mesh.materials === 1), JSON.stringify(meshes));
  assert.deepEqual(errors, [], errors.join(' | '));
  assert.deepEqual(failures, [], JSON.stringify(failures));
} finally {
  await browser.close();
}
