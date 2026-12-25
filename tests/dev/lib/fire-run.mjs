// Výjezd hasičů na pevné místo: `startFire('car' | 'house' | 'bin')`; běžná nabídka v telefonu vybírá místo podle semínka.
export async function installFire(page) {
  await page.evaluate(() => {
    const g = window.game;
    // Dům: ulice v načteném okolí, u kterých má výběr vhodnou fasádu; přednost má dům ze starších snímků.
    window.houseStreets = () => {
      const { graph } = g.roads, seen = new Set(), found = [];
      for (let x = -300; x <= 300; x += 40) for (let z = -300; z <= 300; z += 40) {
        const r = graph.nearest(x, z, 'car', 30);
        if (!r || seen.has(r.edge) || !g.world.travelReady(r.x, r.z, 60)) continue;
        seen.add(r.edge);
        const plan = g.fireCall.resolveHousePlan(r);
        if (plan) found.push({ x: r.x, z: r.z, id: plan.buildingId, d: Math.hypot(r.x + 130, r.z - 7) });
      }
      found.sort((a, b) => (b.id === 27859077) - (a.id === 27859077) || a.d - b.d);
      return { total: seen.size, found };
    };
    // Bez `real` se oheň uhasí za pár sekund; skutečnou dobu hašení ověřuje mission-fire-bin.mjs.
    window.startFire = (kind, x = -8, z = 8, real = false) => {
      if (kind === 'house') {
        const best = window.houseStreets().found[0];
        if (!best) throw Error('V načteném okolí není ulice s vhodným domem');
        ({ x, z } = best);
      }
      const p = g.player.pos, road = g.roads.graph.nearest(p.x, p.z, 'car', 300);
      const base = g.vehicles.deliverySpot() ?? { x: road.x, z: road.z, h: 0 };
      // Šířka 0 a směr na sever: hořící auto stojí přesně na místě; hydrant si scénář přistaví 16 m jižně od něj.
      g.fireCall.startAt(kind, { x, z, edge: -1, heading: Math.PI, street: 'Staroměstské náměstí', width: 0, meters: 500 }, base);
      if (!real) g.fires.knockdown = 1.5;
      if (g.fireCall.hydrant) g.fireCall.placeHydrant({ x, z: z + 16, pillar: true });
    };
    /** Natočí pohled tak, aby proud z ústí proudnice dopadl na bod země nebo do okna. */
    window.aimFire = (target, facade, vessel) => {
      const p = g.player.pos, dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz);
      g.rig.yaw = Math.atan2(dx, dz) + Math.asin(0.1 / d);
      // Do nádoby se míří podle její skutečné výšky, v kopci je výš nebo níž než hasič; dostřik na zem počítá hra po rovině.
      // Osa proudnice prochází bodem u boku, 0,24 m před tělem a 1,1 m vysoko; ústí je o 0,53 m dál.
      const reach = Math.sqrt(d * d - 0.01) - 0.24;
      g.rig.pitch = facade ? -Math.atan2(target.y - (p.y + 1.1), reach) : Math.atan((vessel ? p.y + 1.05 - target.y : 1.05) / (reach - 0.48));
    };
  });
}
