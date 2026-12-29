// Silniční graf, A*, semafory, navigace a geometrie silnic (src/roads, src/data/roadCodec.mjs).
import { describe, it, expect } from 'vitest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, NODE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import type { TerrainData, TileData } from '../../src/data/types';
import { RoadIndex } from '../../src/roads/workerRoads';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { signalColor, signalStops, nodeStats, PHASE, CYCLE, greenLeft, stopOffset } from '../../src/roads/signals';
import {
  announceDistances, buildManeuvers, classifyTurn, headingAt, pointAtS, turnAngle, phrase, spokenDistance,
  projectOnRoute, roundDistance, formatDistance, lastLegHtml, TURN_ICON,
} from '../../src/roads/navLogic';
import { headRamp, railOverlaps, railsBeside, buildRoadTile, pavedServiceLinks, terrainSurface, coordKey, KIND, trackStates, TRACK } from '../../src/roads/roadGeometry';
import { readRoads } from '../../tools/lib/road-files.mjs';

const C = (name: string) => ROAD_CLASSES.indexOf(name);
const CAR2 = EDGE.CAR_F | EDGE.CAR_B | EDGE.BIKE_F | EDGE.BIKE_B | EDGE.FOOT;

/**
 * Mřížka 3 × 3 uzlů po 100 m (x = východ, z = jih):
 *   0 — 1 — 2
 *   |   |   |
 *   3 — 4 — 5
 *   |   |   |
 *   6 — 7 — 8
 * Hrana 1→4 je jednosměrka (jen na jih), uzel 4 má semafor, hrana 0–3 je jen pro pěší.
 */
function grid(): RoadGraphInput {
  const nodes = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) nodes.push({ x: i * 100, z: j * 100, flags: i === 1 && j === 1 ? NODE.SIGNAL : 0 });
  const ways = [
    { id: 10, cls: C('residential'), lanes: 2, speed: 50, w: 8, flags: WAY.AI | WAY.SIDEWALK_L | WAY.SIDEWALK_R, surf: 0, name: 0 },
    { id: 11, cls: C('residential'), lanes: 1, speed: 50, w: 6, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 1 },
    { id: 12, cls: C('footway'), lanes: 0, speed: 5, w: 2.5, flags: 0, surf: 2, name: -1 },
  ];
  const e = (a: number, b: number, way = 0, flags = CAR2, shape: number[] = []) => ({ a, b, way, flags, shape });
  const edges = [
    e(0, 1), e(1, 2), e(3, 4, 0, CAR2 | EDGE.SIG_B), e(4, 5, 0, CAR2 | EDGE.SIG_A), e(6, 7), e(7, 8),
    e(0, 3, 2, EDGE.FOOT), e(1, 4, 1, EDGE.CAR_F | EDGE.BIKE_F | EDGE.FOOT | EDGE.SIG_B, [100, 50]), e(2, 5), e(3, 6), e(4, 7), e(5, 8),
  ].sort((p, q) => p.a - q.a || p.b - q.b); // kodér vyžaduje hrany seřazené podle a
  return { names: ['Hlavní', 'Jednosměrná'], ways, nodes, edges };
}

describe('styk dvou OSM cest jedné ulice', () => {
  const roads = [
    { id: 1, p: new Float32Array([10, 50, 50, 50]), t: 'residential', w: 6 },
    { id: 2, p: new Float32Array([50, 50, 90, 80]), t: 'residential', w: 6 },
  ];
  const joins = new Map([[coordKey(50, 50), [{ id: 1, dx: -1, dz: 0 }, { id: 2, dx: 0.8, dz: 0.6 }]]]);
  const build = (over: object) => buildRoadTile({
    rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads, rails: [], junctions: new Map(), crossings: [], stops: [], height: () => 0,
    way: () => ({ cls: 'residential', lanes: 2, w: 6, flags: 6, surf: 0 }), ...over,
  })[0]!;
  /** vnější hrany vozovky u uzlu: vrcholy s |u| = 3 do 4 m od styku */
  const edges = (g: ReturnType<typeof build>) => {
    const out = new Set<string>();
    for (let i = 0; i < g.position.length / 3; i++) {
      const x = g.position[i * 3], z = g.position[i * 3 + 2];
      if (Math.hypot(x - 50, z - 50) < 4 && Math.abs(Math.abs(g.road[i * 4]) - 3) < 0.01) out.add(`${x.toFixed(2)},${z.toFixed(2)}`);
    }
    return out;
  };
  it('má společné hrany bez zubu a stejný počet trojúhelníků', () => {
    const before = build({}), after = build({ joins });
    expect(edges(before).size).toBe(4);
    expect(edges(after).size).toBe(2);
    expect(after.index.length).toBe(before.index.length);
  });
  it('napojení na most a ostrý zpětný zlom nechá kolmé', () => {
    const bridge = [roads[0], { ...roads[1], bridge: 1 as const }];
    expect([...build({ roads: bridge, joins }).position]).toEqual([...build({ roads: bridge }).position]);
    const back = new Map([[coordKey(50, 50), [{ id: 1, dx: -1, dz: 0 }, { id: 2, dx: -0.8, dz: 0.6 }]]]);
    expect(edges(build({ roads: [roads[0]], joins: back }))).toEqual(edges(build({ roads: [roads[0]] })));
  });
});

describe('přechod s vlastní cestou', () => {
  const build = (flags: number) => {
    const g = buildRoadTile({
      rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, rails: [], junctions: new Map(), crossings: [], stops: [], height: () => 0,
      roads: [{ id: 2, p: new Float32Array([50, 94, 50, 106]), t: 'crossing', w: 3 }, { id: 1, p: new Float32Array([10, 100, 90, 100]), t: 'residential', w: 8 }],
      way: (id) => id === 1 ? { cls: 'residential', lanes: 2, w: 8, flags: 0, surf: 0 } : { cls: 'crossing', lanes: 0, w: 3, flags, surf: 2 },
    })[0]!;
    const z = (kind: number) => [...new Set(Array.from(g.mask, (_, i) => i).filter((i) => g.road[i * 4 + 3] >> 8 === kind).map((i) => +g.position[i * 3 + 2].toFixed(1)))].sort((a, b) => a - b);
    return { zebra: z(KIND.zebra), walk: z(KIND.footway) };
  };
  it('bez značení nemá zebru: ve vozovce nic, mimo ni jen pokračování chodníku', () => {
    expect(build(0)).toEqual({ zebra: [96, 104], walk: [94, 96, 104, 106] });
    expect(build(WAY.UNMARKED)).toEqual({ zebra: [], walk: [94, 96, 104, 106] });
  });
});

describe('přechod přes hranici dlaždice a obrubník z OSM', () => {
  // silnice podél x v z = 497 (šířka 8: 493–501), přechod napříč v x = 50 od osy chodníku z = 488 k ose chodníku z = 506
  const walk = ROAD_CLASSES.indexOf('footway');
  const way = (id: number, cls: number, w: number) => ({ id, cls, lanes: 0, speed: 30, w, flags: 0, surf: 0, name: -1 });
  const nodes = [[10, 497], [90, 497], [50, 488], [50, 497], [50, 506], [30, 488], [70, 488], [30, 506], [70, 506]].map(([x, z]) => ({ x, z, flags: 0 }));
  const edge = (a: number, b: number, w: number) => ({ a, b, way: w, flags: w ? EDGE.FOOT : EDGE.CAR_F | EDGE.CAR_B, shape: [] });
  const graph = (kerb: boolean) => decodeRoads(encodeRoads({
    names: [], ways: [way(1, ROAD_CLASSES.indexOf('residential'), 8), way(2, ROAD_CLASSES.indexOf('crossing'), 3), way(3, walk, 3), way(4, walk, 3)],
    nodes: nodes.map((n, i) => i === 2 && kerb ? { ...n, flags: NODE.KERB } : n),
    edges: [edge(0, 3, 0), edge(3, 1, 0), edge(2, 3, 1), edge(3, 4, 1), edge(5, 2, 2), edge(2, 6, 2), edge(7, 4, 3), edge(4, 8, 3)].sort((a, b) => a.a - b.a),
  }).buffer as ArrayBuffer);
  const span = (kerb: boolean, kind: number) => {
    const index = new RoadIndex(graph(kerb)), z: number[] = [];
    for (const [tz, z0, z1] of [[0, 488, 500], [1, 500, 506]]) {
      const roads = [{ id: 2, p: new Float32Array([50, z0, 50, z1]), t: 'crossing', w: 3 }, ...(tz ? [] : [{ id: 1, p: new Float32Array([10, 497, 90, 497]), t: 'residential', w: 8 }])];
      const tile = { tx: 0, tz, buildings: [], roads, rails: [], areas: [], waters: [], trees: new Float32Array(0), pois: [], buildingParts: [] } as unknown as TileData;
      for (const g of index.build(tile, flat)) for (let i = 0; g && i < g.mask.length; i++) if (g.road[i * 4 + 3] >> 8 === kind) z.push(+g.position[i * 3 + 2].toFixed(1));
    }
    return [...new Set(z)].sort((a, b) => a - b);
  };
  const flat = { x0: -1000, z0: -1000, cell: 100, nx: 40, nz: 40, waterLevelAsl: 0, heights: new Float32Array(1600) } as unknown as TerrainData;
  it('obě dlaždice nakreslí svou část zebry a ta končí na okraji vozovky', () => {
    const z = span(false, KIND.zebra);
    expect(z[0]).toBeCloseTo(493, 0);
    expect(z).toContain(500);
    expect(z[z.length - 1]).toBeCloseTo(501, 0);
  });
  it('konec, kde má OSM obrubník, se nezkracuje', () => {
    expect(span(true, KIND.zebra)[0]).toBeCloseTo(488, 0);
  });
});

describe('povrch obslužných spojek', () => {
  it('přebírá dlažbu v krátké skupině mezi dvěma dlážděnými cestami', () => {
    const roads = [
      { id: 1, p: new Float32Array([10, 10, 25, 10]), t: 'living_street', w: 5 },
      { id: 2, p: new Float32Array([25, 10, 40, 10]), t: 'service', w: 4 },
      { id: 3, p: new Float32Array([40, 10, 60, 10]), t: 'service', w: 4 },
      { id: 4, p: new Float32Array([60, 10, 80, 10]), t: 'pedestrian', w: 4 },
      { id: 5, p: new Float32Array([25, 40, 60, 40]), t: 'service', w: 4 },
    ];
    const rect = { minX: 0, minZ: 0, maxX: 100, maxZ: 100 };
    const way = (id: number) => ({
      cls: roads[id - 1].t, w: 4, flags: 0, lanes: 1, surf: id === 1 ? 1 : id === 4 ? 2 : 0,
    });
    expect([...pavedServiceLinks({ roads, way, rect })]).toEqual([2, 3]);
    expect(pavedServiceLinks({ roads: roads.filter(r => r.id !== 4), way, rect }).size).toBe(0);
  });
});

describe('kodek roads.bin', () => {
  it('zakóduje a dekóduje graf beze ztráty (dm přesnost, délky hran)', () => {
    const inp = grid();
    const d = decodeRoads(encodeRoads(inp));
    expect(d.names).toEqual(['Hlavní', 'Jednosměrná']);
    expect(Array.from(d.ways.id)).toEqual([10, 11, 12]);
    expect(d.ways.w[0]).toBeCloseTo(8);
    expect(d.nodes.x.length).toBe(9);
    expect(d.edges.a.length).toBe(12);
    const oneway = d.edges.way.indexOf(1);
    expect(d.edges.len[oneway]).toBeCloseTo(100);
    expect(Array.from(d.shape.slice(d.edges.shapeStart[oneway] * 2, d.edges.shapeStart[oneway + 1] * 2))).toEqual([100, 50]);
    expect(Array.from(encodeRoads(inp))).toEqual(Array.from(encodeRoads(grid()))); // deterministické
  });
});

describe('RoadGraph a A*', () => {
  const g = new RoadGraph(decodeRoads(encodeRoads(grid())));

  it('krátký dotaz dosáhne přes hranici buňky přesně na mez poloměru', () => {
    expect(g.nearest(30, -12, null, 12)).toMatchObject({ x: 30, z: 0, dist: 12 });
    expect(g.nearest(30, -12, null, 11.99)).toBeNull();
    expect(g.nearest(99, 40, null, 12)).toMatchObject({ x: 100, z: 40, dist: 1 });
  });

  it('přichytí bod k nejbližší hraně pro daný režim', () => {
    const p = g.nearest(30, 8, 'car')!;
    expect(g.d.edges.a[p.edge]).toBe(0);
    expect(g.d.edges.b[p.edge]).toBe(1);
    expect(p.s).toBeCloseTo(30, 1);
    expect(p.dist).toBeCloseTo(8, 1);
    // chodník 0–3 není pro auta
    const f = g.nearest(5, 50, 'foot')!;
    expect(g.d.edges.way[f.edge]).toBe(2);
    const c = g.nearest(5, 50, 'car')!;
    expect(g.d.edges.way[c.edge]).not.toBe(2);
  });

  it('auto respektuje jednosměrku, pěší ne; trasa je spojitá a délka sedí', () => {
    // z bodu u uzlu 4 do bodu u uzlu 1: autem nelze proti jednosměrce 1→4 (objížďka přes 3/5)
    const from = g.nearest(100, 98, 'car')!; // na hraně 1–4 nebo 3–4/4–5 u uzlu 4
    const to = g.nearest(100, 2, 'car')!;
    const car = g.route(from, to, 'car')!;
    const foot = g.route(g.nearest(100, 98, 'foot')!, g.nearest(100, 2, 'foot')!, 'foot')!;
    expect(foot.length).toBeLessThan(100);
    expect(car.length).toBeGreaterThan(200);
    for (const r of [car, foot]) {
      let sum = 0;
      for (let i = 2; i < r.points.length; i += 2) {
        const d = Math.hypot(r.points[i] - r.points[i - 2], r.points[i + 1] - r.points[i - 1]);
        expect(d).toBeLessThan(101);
        sum += d;
      }
      expect(sum).toBeCloseTo(r.length, 3);
      // žádné zpětné „špičky“: po sobě jdoucí úseky se neotáčí o 180°
      for (let i = 4; i < r.points.length; i += 2) {
        const ax = r.points[i - 2] - r.points[i - 4], az = r.points[i - 1] - r.points[i - 3];
        const bx = r.points[i] - r.points[i - 2], bz = r.points[i + 1] - r.points[i - 1];
        expect((ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1)).toBeGreaterThan(-0.99);
      }
    }
  });

  it('najde nejkratší cestu přes mřížku a čas zahrnuje semafor', () => {
    const r = g.routeXZ(0, 0, 200, 200, 'car')!;
    expect(r.length).toBeCloseTo(400, 0);
    expect(r.points[0]).toBeCloseTo(0); expect(r.points[r.points.length - 1]).toBeCloseTo(200);
    const onSame = g.route(g.nearest(10, 0, 'car')!, g.nearest(60, 0, 'car')!, 'car')!;
    expect(onSame.length).toBeCloseTo(50, 1);
    expect(onSame.steps.length).toBe(1);
    // průjezd přes semafor (3→4→5) je dražší než stejná délka bez něj (6→7→8)
    const viaSignal = g.route(g.nearest(0, 100, 'car')!, g.nearest(200, 100, 'car')!, 'car')!;
    const free = g.route(g.nearest(0, 200, 'car')!, g.nearest(200, 200, 'car')!, 'car')!;
    expect(viaSignal.time).toBeGreaterThan(free.time);
  });

  it('vrací null, když cesta neexistuje', () => {
    const inp = grid();
    inp.nodes.push({ x: 1000, z: 1000, flags: 0 }, { x: 1100, z: 1000, flags: 0 });
    inp.edges.push({ a: 9, b: 10, way: 0, flags: CAR2, shape: [] }); // a = 9 je největší, pořadí zůstává
    const g2 = new RoadGraph(decodeRoads(encodeRoads(inp)));
    expect(g2.route(g2.nearest(50, 0, null)!, g2.nearest(1050, 1000, null)!, 'car')).toBeNull();
  });
});

describe('semafory', () => {
  it('fáze se střídají: zelená → žlutá → červená, skupiny proti sobě', () => {
    expect(signalColor(0, 0, 0)).toBe('green');
    expect(signalColor(0, 0, 1)).toBe('red');
    expect(signalColor(PHASE.green + 1, 0, 0)).toBe('amber');
    expect(signalColor(PHASE.green + PHASE.amber + 0.5, 0, 0)).toBe('red');
    expect(signalColor(CYCLE / 2 + 1, 0, 1)).toBe('green');
    expect(signalColor(CYCLE + 1, 0, 0)).toBe('green');
    // nikdy nesvítí zelená oběma skupinám
    for (let t = 0; t < CYCLE * 2; t += 0.5) expect(signalColor(t, 7, 0) === 'green' && signalColor(t, 7, 1) === 'green').toBe(false);
    expect(greenLeft(2, 0, 0)).toBeCloseTo(PHASE.green - 2);
    expect(greenLeft(2, 0, 1)).toBe(0);
  });

  it('stopčáry před křižovatkou, skupiny podle osy jízdy', () => {
    const d = decodeRoads(encodeRoads(grid()));
    const { carDegree, nodeWidth } = nodeStats(d);
    expect(carDegree[4]).toBe(4);
    const stops = signalStops(d, carDegree, nodeWidth);
    // 3→4 (na východ), 5→4 (na západ), 1→4 (na jih)
    expect(stops.length).toBe(3);
    const off = stopOffset(4, 8);
    const east = stops.find((s) => Math.abs(s.h - Math.PI / 2) < 0.01)!;
    expect(east.x).toBeCloseTo(100 - off, 1);
    expect(east.u0).toBe(0); // obousměrná: jen pravá polovina
    const west = stops.find((s) => Math.abs(Math.abs(s.h) - Math.PI / 2) < 0.01 && s !== east)!;
    expect(west.x).toBeCloseTo(100 + off, 1);
    const south = stops.find((s) => Math.abs(s.h) < 0.01)!;
    expect(south.u0).toBeLessThan(0); // jednosměrka přes celou šířku
    expect(east.ctrl).toBe(south.ctrl);
    expect(east.group).toBe(west.group);
    expect(south.group).not.toBe(east.group);
  });
});

describe('navigace', () => {
  it('rozpozná odbočení vpravo a vlevo (x = východ, z = jih)', () => {
    // na sever (π) a pak na východ (π/2) = vpravo
    expect(classifyTurn(turnAngle(Math.PI, Math.PI / 2))).toBe('right');
    expect(classifyTurn(turnAngle(Math.PI, -Math.PI / 2))).toBe('left');
    expect(classifyTurn(turnAngle(0, 0.2))).toBe('straight');
    expect(classifyTurn(turnAngle(0, Math.PI))).toBe('uturn');
  });

  it('manévry na trase ve tvaru L a české pokyny', () => {
    // na sever 200 m, pak na východ 150 m
    const pts = [0, 0, 0, -200, 150, -200];
    const cum = [0, 200, 350];
    const m = buildManeuvers(pts, cum, [{ s: 200, choice: true, street: 'Národní' }]);
    expect(m.map((x) => x.type)).toEqual(['right', 'arrive']);
    expect(phrase(m[0], 200)).toBe('Za 200 metrů odbočte vpravo do ulice Národní.');
    expect(phrase(m[0], 10)).toBe('Odbočte vpravo do ulice Národní.');
    expect(phrase(m[1], null)).toBe('Jste v cíli.');
    // bez volby (ohyb silnice) se nehlásí
    expect(buildManeuvers(pts, cum, [{ s: 200, choice: false }]).length).toBe(1);
    const p = projectOnRoute(pts, cum, 140, -190, 0, 1000);
    expect(p.s).toBeCloseTo(340, 1);
    expect(p.dist).toBeCloseTo(10, 1);
  });

  it('zaokrouhluje a skloňuje vzdálenosti', () => {
    expect(roundDistance(212)).toBe(200);
    expect(roundDistance(20)).toBe(0);
    expect(spokenDistance(480)).toBe('500 metrů');
    expect(spokenDistance(1000)).toBe('1 kilometr');
    expect(spokenDistance(2100)).toBe('2 kilometry');
    expect(spokenDistance(1600)).toBe('1,5 kilometru');
    expect(spokenDistance(7000)).toBe('7 kilometrů');
    expect(formatDistance(2340)).toBe('2,3\u00a0km');
    expect(formatDistance(347)).toBe('350\u00a0m');
    expect(formatDistance(40)).toBe('40\u00a0m');
    expect(formatDistance(994)).toBe('990\u00a0m');
    expect(formatDistance(995)).toBe('1000\u00a0m');
    expect(formatDistance(1000)).toBe('1,0\u00a0km');
  });
});

describe('geometrie silnic', () => {
  const terrain = { x0: 0, z0: 0, cell: 10, nx: 60, nz: 60, waterLevelAsl: 190, heights: new Float32Array(3600).map((_, i) => ((i % 60) * 0.3 + Math.floor(i / 60) * 0.1) % 7) };

  it('výška povrchu odpovídá trojúhelníkům terénu (v uzlech mřížky přesně)', () => {
    expect(terrainSurface(terrain, 20, 30)).toBeCloseTo(terrain.heights[3 * 60 + 2], 5);
    // na úhlopříčce (i,j)–(i+1,j+1) průměr rohů
    const a = terrain.heights[3 * 60 + 2], c = terrain.heights[4 * 60 + 3];
    expect(terrainSurface(terrain, 25, 35)).toBeCloseTo((a + c) / 2, 5);
  });

  it('vozovka s chodníky, chodníky přerušené v křižovatce, stopčára a zebra', () => {
    const roadA = { id: 1, p: new Float32Array([10, 100, 250, 100]), w: 8, t: 'residential' };
    const roadB = { id: 2, p: new Float32Array([130, 10, 130, 100, 130, 240]), w: 8, t: 'residential' };
    const junctions = new Map([[coordKey(130, 100), [{ id: 1, w: 8 }, { id: 2, w: 8 }]]]);
    const geo = buildRoadTile({
      rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads: [roadA, roadB], rails: [],
      way: (id) => ({ cls: 'residential', lanes: 2, w: 8, flags: WAY.SIDEWALK_L | WAY.SIDEWALK_R | (id === 2 ? WAY.ONEWAY : 0), surf: 0 }),
      junctions, crossings: [{ x: 60, z: 100, h: Math.PI / 2, w: 8 }], stops: [{ x: 120, z: 102, h: Math.PI / 2, u0: 0, u1: 4 }],
      height: () => 1,
    });
    const g = geo[0]!;
    expect(geo.slice(1).every((x) => x === null)).toBe(true);
    expect(g.index.length % 3).toBe(0);
    const kinds = new Set<number>();
    let sidewalkNearJunction = 0;
    for (let i = 0; i < g.road.length / 4; i++) {
      const kind = Math.round(g.road[i * 4 + 3]) >> 8;
      kinds.add(kind);
      const x = g.position[i * 3], z = g.position[i * 3 + 2];
      if (kind === KIND.sidewalk && Math.hypot(x - 130, z - 100) < 4) sidewalkNearJunction++;
      expect(g.position[i * 3 + 1]).toBeGreaterThan(1);
      expect(g.position[i * 3 + 1]).toBeLessThan(1.3);
    }
    for (const k of [KIND.carriage, KIND.sidewalk, KIND.curb, KIND.zebra, KIND.stopline]) expect(kinds.has(k)).toBe(true);
    expect(sidewalkNearJunction).toBe(0);
    // značení v křižovatce vypnuté (aMask = 0)
    let maskedInJunction = false;
    for (let i = 0; i < g.mask.length; i++) {
      const x = g.position[i * 3], z = g.position[i * 3 + 2];
      if ((Math.round(g.road[i * 4 + 3]) >> 8) === KIND.carriage && Math.hypot(x - 130, z - 100) < 5 && g.mask[i] === 0) maskedInJunction = true;
    }
    expect(maskedInJunction).toBe(true);
  });

  it('zebra se zkrátí na vozovku na konci, který leží na ose chodníku; konec u obrubníku jen o rozdíl šířek', () => {
    const way = (id: number, t: string, ...p: number[]) => ({ id, p: new Float32Array(p), w: t === 'footway' ? 2 : 8, t });
    const build = (...roads: ReturnType<typeof way>[]) => {
      const g = buildRoadTile({
        rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 },
        // přechod nejdřív: na pořadí cest v dlaždici nezáleží
        roads: [way(5, 'footway', 50, 90, 50, 112), ...roads], rails: [],
        way: id => ({ cls: id === 5 ? 'crossing' : id < 5 ? 'residential' : 'footway', lanes: 2, w: 8, flags: 0, surf: 0 }),
        junctions: new Map(), crossings: [], stops: [], height: () => 0,
      })[0]!;
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < g.road.length / 4; i++) if (g.road[i * 4 + 3] >> 8 === KIND.zebra) { min = Math.min(min, g.position[i * 3 + 2]); max = Math.max(max, g.position[i * 3 + 2]); }
      return [min, max].map(v => Math.round(v * 10) / 10);
    };
    const road = way(1, 'residential', 10, 100, 110, 100);
    const north = way(6, 'footway', 20, 90, 50, 90, 80, 90), south = way(7, 'footway', 20, 112, 50, 112, 80, 112);
    expect(build(road, north, south)).toEqual([96, 104]);
    // jižní konec u obrubníku: dál vede jediná spojka
    expect(build(road, north, way(7, 'footway', 50, 112, 50, 115))).toEqual([96, 112]);
    expect(build(road)).toEqual([90, 112]);
    // obrubník o kousek dál než kreslená vozovka: pruhy nesmějí na chodník
    expect(build(way(1, 'residential', 10, 107, 110, 107), north, way(7, 'footway', 50, 112, 50, 115))).toEqual([103, 111]);
    // dvě vozovky: střed mezi nimi se nepřerušuje
    expect(build(way(1, 'residential', 10, 96, 110, 96), way(2, 'residential', 10, 107, 110, 107), north, south)).toEqual([92, 111]);
    // vozovka v dlaždici chybí
    expect(build(north, south)).toEqual([90, 112]);
  });

  it('opravy patří jen na asfalt a jejich posun nemění fázi značení', () => {
    const build = (id: number, surf: number) => buildRoadTile({
      rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 },
      roads: [{ id, p: new Float32Array([10, 100, 110, 100]), w: 8, t: 'residential' }],
      rails: [], way: () => ({ cls: 'residential', lanes: 2, w: 8, flags: 0, surf }),
      junctions: new Map(), crossings: [], stops: [], height: () => 1,
    })[0]!.road;
    const a = build(11, 0), b = build(19, 0);
    expect(a[1]).not.toBe(b[1]);
    expect(a[1] % 9).toBe(b[1] % 9);
    expect(build(11, 1)[3] & 128).toBe(128);
    for (const surf of [2, 3, 4]) expect(build(11, surf)[3] >> 8).toBe(KIND.nonAsphalt);
  });

  it('trať ve vozovce má povrch vozovky (asfalt nebo kostky), mimo ni štěrk s pražci (#211)', () => {
    // ulice z asfaltu x 10–110, z kostek x 150–250, trať podél obou a dál po samostatném tělese do x 400
    const roads = [
      { id: 1, p: new Float32Array([10, 100, 110, 100]), w: 10, t: 'secondary' },
      { id: 2, p: new Float32Array([150, 100, 250, 100]), w: 10, t: 'secondary' },
    ];
    const g = buildRoadTile({
      rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads,
      rails: [{ id: 9, p: new Float32Array([20, 101.5, 400, 101.5]), t: 'tram' }],
      way: (id) => ({ cls: 'secondary', lanes: 2, w: 10, flags: 0, surf: id === 2 ? 1 : 0 }),
      junctions: new Map(), crossings: [], stops: [], height: () => 1,
    });
    /** kód pásu trati u bodu x (vrcholy kolem osy trati) */
    const codeAt = (x: number) => {
      const codes = new Set<number>();
      for (const q of g) if (q) for (let i = 0; i < q.road.length / 4; i++) {
        const code = Math.round(q.road[i * 4 + 3]);
        if (code >> 8 === KIND.tram && Math.abs(q.position[i * 3] - x) < 9) codes.add(code & 192);
      }
      return [...codes];
    };
    expect(codeAt(60)).toEqual([0]); // asfalt
    expect(codeAt(200)).toEqual([128]); // kostky
    expect(codeAt(330)).toEqual([64]); // štěrk
  });

  it('v křížení kolejí leží kolejnice obou nad dlažbou té druhé', () => {
    const tracks = [[200, 100, 300, 100], [250, 50, 250, 150], [200, 104, 300, 104]].map((p, i) => ({ id: i, p: new Float32Array(p), t: 'tram' }));
    const tile = (rails: typeof tracks) => buildRoadTile({
      rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads: [], rails, way: () => ({ cls: 'secondary', lanes: 2, w: 10, flags: 0, surf: 0 }),
      junctions: new Map(), crossings: [], stops: [], height: () => 1,
    }).filter((q) => q !== null);
    /** vrcholy hlav kolejnic vyzdvižené nad pás trati */
    const heads = (rails: typeof tracks) => tile(rails).flatMap((q) => Array.from({ length: q.position.length / 3 }, (_, i) => ({ x: q.position[i * 3], y: q.position[i * 3 + 1], z: q.position[i * 3 + 2] })))
      .filter((v) => v.y > 1.075);
    const cross = heads(tracks);
    expect(cross.some((v) => Math.abs(v.x - 250) < 4 && Math.abs(Math.abs(v.z - 100) - 0.77) < 0.02)).toBe(true); // první kolej
    expect(cross.some((v) => Math.abs(v.z - 102) < 6 && Math.abs(Math.abs(v.x - 250) - 0.77) < 0.02)).toBe(true); // příčná
    expect(cross.every((v) => Math.hypot(v.x - 250, v.z - 102) < 9)).toBe(true); // jinde nic navíc
    expect(heads([tracks[0], tracks[2]])).toHaveLength(0); // souběžné koleje se nepřekrývají
    expect(railOverlaps(tracks[0].p, tracks.map((t) => t.p))!.at(50)).toBe(true);
  });

  it('mezi souběžnými pásy trati nezbývá škvíra se značením vozovky, vnější okraj zůstává', () => {
    for (const gap of [2.7, 3, 3.2, 3.6]) {
      const rails = [[200, 100, 300, 100], [300, 100 + gap, 200, 100 + gap]].map((p, i) => ({ id: i, p: new Float32Array(p), t: 'tram' }));
      const quads = buildRoadTile({
        rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads: [{ id: 9, p: [150, 101, 350, 101], w: 12, c: 'secondary' }] as never, rails,
        way: () => ({ cls: 'secondary', lanes: 2, w: 12, flags: 0, surf: 0 }), junctions: new Map(), crossings: [], stops: [], height: () => 1,
      }).filter((q) => q !== null), z: number[] = [];
      for (const q of quads) for (let i = 0; i < q.position.length / 3; i++) if ((Math.round(q.road[i * 4 + 3]) >> 8) === KIND.tram) z.push(q.position[i * 3 + 2]);
      const wide = gap >= 2.6 && gap <= 3.3 ? 1.65 : 1.45;
      expect(Math.min(...z)).toBeCloseTo(100 - 1.45); expect(Math.max(...z)).toBeCloseTo(100 + gap + 1.45);
      expect(z.some((v) => Math.abs(v - 100 - wide) < 1e-3), String(gap)).toBe(true);
      expect(z.some((v) => Math.abs(v - 100 - gap + wide) < 1e-3)).toBe(true);
    }
    expect(railsBeside([0, 0, 50, 0], [[0, 3, 50, 3]])!.at(20)).toBe(2);
    expect(railsBeside([0, 0, 50, 0], [[0, -3, 50, -3]])!.at(20)).toBe(1);
    expect(railsBeside([0, 0, 50, 0], [[0, 4, 50, 4]])).toBeNull();
    // čtyřmetrová mezera v souběhu šířku nepřeruší
    expect(railsBeside([0, 0, 50, 0], [[0, 3, 20, 3], [24, 3, 50, 3]])!.breaks).toEqual([]);
  });

  it('hlava kolejnice sjede za koncem výhybky plynule na úroveň pásu', () => {
    const r = headRamp([10.5, 20.5], (s) => Math.round(s) > 10 && Math.round(s) <= 20);
    expect([5, 9, 10, 12, 18, 21.25, 22].map((s) => +r.lift(s).toFixed(2))).toEqual([0, 0.7, 0.9, 1, 1, 0.85, 0.7]);
    expect(r.breaks).toEqual([5.5, 25.5]);
  });

  it('krátký ostrůvek jiného povrchu trati převezme povrch okolí, delší úsek zůstane (#211)', () => {
    const line = [0, 0, 100, 0];
    // vozovka všude kromě mezery 40–46 m (ostrůvek) a 70–90 m (samostatné těleso)
    const tr = trackStates(line, (x) => (x > 40 && x < 46) || (x > 70 && x < 90) ? TRACK.ballast : TRACK.road);
    expect(tr.at(43)).toBe(TRACK.road);
    expect(tr.at(80)).toBe(TRACK.ballast);
    expect(tr.breaks).toEqual([71, 89]);
  });

  it('pásy sledují trojúhelníky terénu: terén nikde neprorůstá povrchem silnice (#211)', () => {
    // zvlněný terén s hřbety po 10 m: rovný pás mezi vzorky by podbíhal úhlopříčky a hrany buněk
    const hilly = { ...terrain, heights: new Float32Array(3600).map((_, i) => ((i % 60) % 2) * 0.4 + (Math.floor(i / 60) % 3) * 0.25) };
    const H = (x: number, z: number) => terrainSurface(hilly, x, z);
    const roads = [
      { id: 1, p: new Float32Array([13, 47, 231, 122]), w: 10, t: 'primary' },
      { id: 2, p: new Float32Array([40, 200, 180, 60]), w: 3, t: 'footway' },
    ];
    const build = (grid?: typeof hilly) => buildRoadTile({
      rect: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 }, roads, rails: [],
      way: (id) => (id === 1 ? { cls: 'primary', lanes: 2, w: 10, flags: WAY.SIDEWALK_L | WAY.SIDEWALK_R, surf: 0 } : undefined),
      junctions: new Map(), crossings: [], stops: [], height: H, grid,
    })[0]!;
    /** nejmenší výška povrchu nad terénem (vzorky uvnitř vodorovných trojúhelníků) a plocha půdorysu */
    const probe = (g: NonNullable<ReturnType<typeof build>>) => {
      let minGap = Infinity, area = 0;
      const P = g.position, I = g.index;
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
        const ar = ((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
        if (Math.abs(ar) < 1e-4) continue;
        area += Math.abs(ar);
        for (let i = 1; i < 8; i++) for (let j = 1; i + j < 8; j++) {
          const u = i / 8, v = j / 8, w = 1 - u - v;
          const x = a[0] * w + b[0] * u + c[0] * v, y = a[1] * w + b[1] * u + c[1] * v, z = a[2] * w + b[2] * u + c[2] * v;
          minGap = Math.min(minGap, y - H(x, z));
        }
      }
      return { minGap, area };
    };
    const before = probe(build()), after = probe(build(hilly));
    expect(before.minGap).toBeLessThan(0);
    expect(after.minGap).toBeGreaterThan(0.014);
    // dělení nemění půdorys (ořez beze ztrát, bez překryvů)
    expect(after.area).toBeCloseTo(before.area, 0);
  });
});

describe('commitnutý roads.bin', () => {
  it('celá Praha: semafory, jednosměrky, souvislá síť pro auta i pěší', async () => {
    const { readFileSync } = await import('node:fs');
    const d = readRoads();
    expect(d.nodes.x.length).toBeGreaterThan(100000);
    let signals = 0;
    for (let i = 0; i < d.nodes.flags.length; i++) if (d.nodes.flags[i] & NODE.SIGNAL) signals++;
    expect(signals).toBeGreaterThan(1000);
    let oneway = 0;
    for (let i = 0; i < d.ways.flags.length; i++) if (d.ways.flags[i] & WAY.ONEWAY) oneway++;
    expect(oneway).toBeGreaterThan(5000);
    const g = new RoadGraph(d);
    // Staroměstské nám. → Václavské nám. pěšky, Karlovo nám. → Vinohrady autem
    const foot = g.routeXZ(-20, 0, 470, 700, 'foot')!;
    expect(foot.length).toBeGreaterThan(800);
    expect(foot.length).toBeLessThan(1500);
    const car = g.routeXZ(-100, 1100, 1500, 1500, 'car')!;
    expect(car).not.toBeNull();
    expect(car.steps.every((s) => g.allowed(s.edge, s.forward, 'car'))).toBe(true);
  });
});

// Trasa (0,0) -> (100,0) -> (100,100), kumulované vzdálenosti [0, 100, 200].
const NAV_POINTS = [0, 0, 100, 0, 100, 100];
const NAV_CUM = [0, 100, 200];

describe('panel posledního úseku', () => {
  it.each([['cs', 'Cíl', '1\u00a0min'], ['en', 'Destination', '1\u00a0min']] as const)('%s: vzdálenost do cíle je jen jednou', (lang, target, time) => {
    expect(lastLegHtml('Potraviny', 'pěšky', 11, 1, lang)).toBe(
      `<span class="nav-more">${target}: Potraviny<br></span><small><span class="nav-more">pěšky · </span><b>10\u00a0m</b><span class="nav-more"> · ${time}</span></small>`);
  });
  it('na malém displeji, kde se .nav-more schová, zůstane vzdálenost', () => {
    const compact = lastLegHtml('Potraviny', 'pěšky', 11, 1, 'cs').replace(/<span class="nav-more">.*?<\/span>/g, '');
    expect(compact).toBe('<small><b>10\u00a0m</b></small>');
  });
});

describe('navLogic pointAtS, headingAt a announceDistances', () => {
  it('pointAtS na obou koncích a před začátkem vrací krajní body trasy', () => {
    expect(pointAtS(NAV_POINTS, NAV_CUM, -10)).toEqual([0, 0]);
    expect(pointAtS(NAV_POINTS, NAV_CUM, 0)).toEqual([0, 0]);
    expect(pointAtS(NAV_POINTS, NAV_CUM, 200)).toEqual([100, 100]);
    expect(pointAtS(NAV_POINTS, NAV_CUM, 999)).toEqual([100, 100]);
  });

  it('pointAtS interpoluje lineárně uvnitř obou úseků trasy včetně zlomu', () => {
    expect(pointAtS(NAV_POINTS, NAV_CUM, 25)).toEqual([25, 0]);
    expect(pointAtS(NAV_POINTS, NAV_CUM, 50)).toEqual([50, 0]);
    expect(pointAtS(NAV_POINTS, NAV_CUM, 100)).toEqual([100, 0]);
    expect(pointAtS(NAV_POINTS, NAV_CUM, 125)).toEqual([100, 25]);
    expect(pointAtS(NAV_POINTS, NAV_CUM, 175)).toEqual([100, 75]);
  });

  it('headingAt měří směr právě jednoho úseku a přes roh šikmo', () => {
    expect(headingAt(NAV_POINTS, NAV_CUM, 10, 60)).toBeCloseTo(Math.PI / 2, 12);
    expect(headingAt(NAV_POINTS, NAV_CUM, 110, 190)).toBeCloseTo(0, 12);
    expect(headingAt(NAV_POINTS, NAV_CUM, 90, 110)).toBeCloseTo(Math.PI / 4, 12);
  });

  it('headingAt zpětným pořadím s dává opačný směr', () => {
    expect(headingAt(NAV_POINTS, NAV_CUM, 190, 150)).toBeCloseTo(Math.PI, 12);
    expect(headingAt(NAV_POINTS, NAV_CUM, 60, 10)).toBeCloseTo(-Math.PI / 2, 12);
  });

  it('announceDistances vrací prahy hlášení podle dopravního prostředku', () => {
    expect(announceDistances('car')).toEqual({ far: 250, near: 50 });
    expect(announceDistances('bike')).toEqual({ far: 120, near: 30 });
    expect(announceDistances('foot')).toEqual({ far: 60, near: 15 });
    for (const mode of ['car', 'bike', 'foot'] as const) {
      const { far, near } = announceDistances(mode);
      expect(far).toBeGreaterThan(near);
    }
  });

  it('TURN_ICON má ikonu pro všech devět typů manévrů a všechny jsou různé', () => {
    const types = ['straight', 'slight_left', 'slight_right', 'left', 'right', 'sharp_left', 'sharp_right', 'uturn', 'arrive'] as const;
    expect(Object.keys(TURN_ICON).sort()).toEqual([...types].sort());
    const icons = types.map(t => TURN_ICON[t]);
    expect(new Set(icons).size).toBe(types.length);
    for (const icon of icons) expect(icon.length).toBeGreaterThan(0);
  });
});

it('A* po vyčerpání značek nezdědí uzavřené uzly ani směry staré trasy', () => {
  const g = new RoadGraph(decodeRoads(encodeRoads(grid())));
  const route = () => g.routeXZ(0, 0, 200, 200, 'car');
  const first = route();
  expect(first).not.toBeNull();
  (g as unknown as { curStamp: number }).curStamp = 0x3fff;
  expect(route()).toEqual(first);
  expect(g.routeXZ(200, 200, 0, 0, 'car')).not.toBeNull();
});
