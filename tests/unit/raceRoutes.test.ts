import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { EDGE, SURFACES, WAY } from '../../src/data/roadCodec.mjs';
import { MEET_SITES } from '../../src/racing/raceMeet';
import { RACE_KINDS, ROUTE_LIMITS, generateRoute, lanesOneWay, routeProblem, type RaceRoute } from '../../src/racing/raceRoutes';

const g = new RoadGraph(readRoads('public/data/roads.bin'));
const routes: { site: string; seed: number; r: RaceRoute | null; kind: string }[] = [];
for (const s of MEET_SITES) for (const kind of RACE_KINDS) for (const seed of [1, 2, 3]) {
  routes.push({ site: s.street, seed, kind, r: generateRoute(g, { kind, x: s.x, z: s.z, seed }) });
}
const all = routes.flatMap((q) => (q.r ? [q.r] : []));

describe('trasy nočních závodů na skutečném grafu', () => {
  it('každé místo srazu nabídne sprint i okruh a aspoň polovina i rozjezd', () => {
    const missing = routes.filter((q) => !q.r && q.kind !== 'drag').map((q) => `${q.site} ${q.kind} ${q.seed}`);
    expect(missing).toEqual([]);
    const drag = new Set(routes.filter((q) => q.kind === 'drag' && q.r).map((q) => q.site));
    expect(drag.size).toBeGreaterThanOrEqual(MEET_SITES.length / 2);
  });

  it('nevede pěší zónou, protisměrem, tunelem ani tramvají v dlažbě', () => {
    for (const r of all) {
      expect(routeProblem(g, r), r.id).toBeNull();
      for (const st of r.steps) {
        const w = g.wayOf(st.edge);
        expect(g.d.edges.flags[st.edge] & (st.forward ? EDGE.CAR_F : EDGE.CAR_B)).not.toBe(0);
        expect(['pedestrian', 'living_street', 'residential', 'service', 'footway', 'busway', 'square']).not.toContain(g.className(st.edge));
        expect(g.d.tunnels?.has(st.edge) ?? false).toBe(false);
        if (g.d.ways.flags[w] & WAY.TRAM) expect(['asphalt', 'concrete']).toContain(SURFACES[g.d.ways.surf[w]]);
      }
    }
  });

  it('délky odpovídají druhu a rozjezd je rovný a víceproudý', () => {
    for (const r of all) {
      expect(r.length).toBeGreaterThanOrEqual(ROUTE_LIMITS[r.kind].min - 1);
      expect(r.length).toBeLessThanOrEqual(ROUTE_LIMITS[r.kind].max + 1);
      expect(r.laps).toBe(r.kind === 'circuit' ? (r.length < 2000 ? 3 : 2) : 1);
      if (r.kind === 'drag') {
        for (const st of r.steps) expect(lanesOneWay(g, st.edge)).toBeGreaterThanOrEqual(2);
        const p = r.points, n = p.length;
        expect(Math.hypot(p[n - 2] - p[0], p[n - 1] - p[1])).toBeGreaterThan(395);
      }
      if (r.kind === 'circuit') expect(Math.hypot(r.points[0] - r.points.at(-2)!, r.points[1] - r.points.at(-1)!)).toBeLessThan(1);
    }
  });

  it('kontrolní body jdou po trase za sebou a končí v cíli', () => {
    for (const r of all) {
      let last = 0;
      for (const c of r.checkpoints) { expect(c.s).toBeGreaterThan(last); expect(c.s - last).toBeLessThan(420); last = c.s; }
      expect(last).toBeCloseTo(r.length, 3);
    }
  });

  it('stejné semínko dá stejnou trasu', () => {
    const s = MEET_SITES[0], again = generateRoute(g, { kind: 'sprint', x: s.x, z: s.z, seed: 1 });
    expect(again).toEqual(routes[0].r);
  });

  it('odhalí protisměr, díru i otočku', () => {
    const r = all.find((q) => q.kind === 'sprint' && q.steps.length > 6)!;
    const cut = { kind: r.kind, steps: r.steps.filter((_, i) => i !== 3) };
    expect(routeProblem(g, cut)).toMatch(/nenavazuje/);
    const one = r.steps.findIndex((st) => !g.allowed(st.edge, !st.forward, 'car'));
    const back = r.steps.map((st, i) => (i === one ? { ...st, forward: !st.forward, s0: st.s1, s1: st.s0 } : st));
    expect(routeProblem(g, { kind: r.kind, steps: back })).toMatch(/protisměru/);
  });
});
