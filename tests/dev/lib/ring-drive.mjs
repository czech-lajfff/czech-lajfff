// Po skutečné orientaci hlavních trub; pevný krok stejný pro Mesu i GPU.
export async function driveRing(ids) {
  const game = window.game,
    vm = game.vehicles,
    { graph: g, traffic: tr } = game.roads;
  const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const log = [];
  for (const id of ids) {
    const edges = [...g.d.tunnels].filter(([, p]) => p.tube === id).sort((a, b) => a[1].s0 - b[1].s0);
    if (!edges.length) throw Error('Chybí trouba ' + id);
    const bore = vm.bores.find((b) => b.id === id),
      first = edges[0][0],
      last = edges.at(-1)[0];
    const end = g.pointAt(last, g.d.edges.len[last]);
    const entry = g.d.edges.a[first], exit = g.d.edges.b[last];
    const approach = (node, entering) => {
      let link;
      for (let i = g.adjStart[node]; i < g.adjStart[node + 1]; i++) {
        const e = g.adjEdge[i];
        if (g.d.tunnels.has(e) || g.d.edges.a[e] !== node || g.d.edges.len[e] > 1) continue;
        if (g.allowed(e, entering ? false : true, 'car')) { link = e; break; }
      }
      if (link === undefined) return;
      const surfaceNode = g.d.edges.b[link];
      for (let i = g.adjStart[surfaceNode]; i < g.adjStart[surfaceNode + 1]; i++) {
        const e = g.adjEdge[i];
        if (e === link || g.d.tunnels.has(e) || g.d.edges.len[e] <= 1) continue;
        const forward = entering ? g.d.edges.b[e] === surfaceNode : g.d.edges.a[e] === surfaceNode;
        if (g.allowed(e, forward, 'car'))
          return { edge: e, s: (forward === entering) ? g.d.edges.len[e] - 0.5 : 0.5, x: 0, z: 0, dist: 0 };
      }
    };
    const from = approach(entry, true), to = approach(exit, false);
    const route = from && to && g.route(from, to, 'car');
    const used = route?.steps.filter(st => g.d.tunnels.get(st.edge)?.tube === id);
    const distance = edges.at(-1)[1].s1;
    const approxEta = distance / (70 / 3.6 * 0.85);
    if (used?.length !== edges.length || used.some((st,i) => st.edge !== edges[i][0] || !st.forward) ||
        Math.abs(route.time - approxEta) > 10)
      throw Error('Navigace neprojela tunelem ve správném směru a čase: ' + id);
    if (vm.current) {
      vm.current.speed = 0;
      vm.tryExit();
    }
    game.player.spawn(0, 0); // Nezatarasit výjezd testované AI po předchozí jízdě.
    tr.cars.length = 0;
    // Počet hran poblíž ústí nemusí odpovídat délce: zkus polovinu staničení.
    const [middle, span] = edges.find(([,p]) => p.s1 >= distance / 2);
    const midS = g.d.edges.len[middle] * (distance / 2 - span.s0) / (span.s1 - span.s0);
    const hidden = tr.spawnAt(middle, true, midS, 0);
    tr.render();
    if (tr.visibleCars.includes(hidden)) throw Error('Auto v tunelu prosvítá na povrch ' + id);
    game.player.bore = bore;
    tr.render();
    if (!tr.visibleCars.includes(hidden)) throw Error('Auto ve vlastním tubusu chybí ' + id);
    game.player.bore = undefined;
    tr.cars.length = 0;
    const ai = tr.spawnAt(first, true, 0, 9);
    const visited = new Set();
    for (let i = 0; i < (distance / 9 + 60) * 60 && g.d.tunnels.get(ai.edge)?.tube === id; i++) {
      visited.add(ai.edge);
      tr.t += 1 / 60;
      tr.buildLaneIndex(g);
      tr.step(g, ai, 1 / 60, []);
    }
    if (visited.size !== edges.length || g.d.tunnels.has(ai.edge) || Math.hypot(ai.x - end.x, ai.z - end.z) > 12)
      throw Error(
        'AI nevyjela ze správného portálu: ' +
          JSON.stringify({ id, edge: ai.edge, s: ai.s, v: ai.v, hold: ai.hold, visited: [...visited] })
      );
    tr.cars.length = 0;
    // Trouba začíná už v zářezu před uzlem z OSM, hráč proto jede po její ose od otevřeného konce.
    const axis = bore.axis, stations = [0];
    for (let i = 1; i < axis.length; i++) stations.push(stations[i - 1] + Math.hypot(axis[i].x - axis[i - 1].x, axis[i].z - axis[i - 1].z));
    const total = stations.at(-1), goal = axis.at(-1);
    const along = (at) => {
      const i = Math.max(1, stations.findIndex((q) => q >= at)), a = axis[i - 1], b = axis[i];
      const t = (at - stations[i - 1]) / (stations[i] - stations[i - 1]);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };
    const second = along(Math.min(2, total / 2)), h0 = Math.atan2(second.x - axis[0].x, second.z - axis[0].z);
    const v = new Vehicle('car', axis[0].x - 0.45 * Math.sin(h0), axis[0].z - 0.45 * Math.cos(h0), h0, '#666666');
    v.paid = true;
    vm.addVehicle(v);
    vm.enter(v);
    v.pos.y = game.collision.groundAt(v.pos.x, v.pos.z).y;
    let entered = false,
      under = 0,
      s = 0;
    for (let n = 0; n < (total / 10 + 20) * 60; n++) {
      const ahead = s + 2;
      const target = along(Math.min(total, ahead));
      if (ahead < total) v.heading = Math.atan2(target.x - v.pos.x, target.z - v.pos.z);
      v.speed = 12;
      vm.drive(v, 1 / 60);
      s += v.speed / 60;
      if (v.bore) {
        if (v.bore !== bore) throw Error('Záměna trub ' + id);
        entered = true;
        const surface = game.collision.groundAt(v.pos.x, v.pos.z).y;
        const floor = game.collision.groundAt(v.pos.x, v.pos.z, v.pos.y, undefined, bore).y;
        if (surface - floor > 6 && Math.abs(floor - v.pos.y) < 0.6) under++;
      } else if (entered) break;
    }
    const miss = Math.hypot(v.pos.x - goal.x, v.pos.z - goal.z);
    if (!entered || v.bore || under < 100 || miss > 2)
      throw Error('Průjezd ' + JSON.stringify({ id, entered, under, miss, s, y: v.pos.y }));
    log.push({ id, delka: Math.round(s), ETA_s: Math.round(route.time), odchylka: miss });
    v.speed = 0;
    vm.tryExit();
    vm.removeVehicle(v);
  }
  return log;
}
