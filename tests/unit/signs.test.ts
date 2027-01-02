// Svislé dopravní značky ze silničního grafu (src/roads/signs.ts) a jejich modely (src/roads/signModels.ts).
import { describe, it, expect } from 'vitest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, NODE, WAY, type RoadGraphInput, type RoadGraphData } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import {
  placeSigns, pedSignalPoses, pedSignalHeight, onPosts, SIGN_KERB, CROSSING_SHIFT, SIGN_KINDS, MIN_EDGE, PED_SIGNAL_SHIFT,
  crossingSigned, onStreet, pointFrom, roadSignHeight, signFit, tierOf, type SignPlace,
} from '../../src/roads/signs';
import { signGeometry, signMeshes } from '../../src/roads/signModels';
import type { Crossing } from '../../src/roads/crossings';

const C = (name: string) => ROAD_CLASSES.indexOf(name);
const CAR2 = EDGE.CAR_F | EDGE.CAR_B | EDGE.FOOT;

/**
 * Hlavní silnice (primary, š. 10 m) 11 – 0 – 1 – 2 – 8 v ose z = 0, vedlejší ulice (residential, š. 7 m):
 *   9 (z = 30, OSM give_way) – 10: obousměrná do uzlu 0
 *   3 (z = 80): obousměrná do uzlu 1 (bez značky v OSM)
 *   4 (z = −80): jednosměrka od uzlu 1
 *   7 (z = 80): jednosměrka do uzlu 2
 */
function graph(): RoadGraphInput {
  const nodes = [
    { x: 0, z: 0, flags: 0 }, // 0
    { x: 100, z: 0, flags: 0 }, // 1
    { x: 200, z: 0, flags: 0 }, // 2
    { x: 100, z: 80, flags: 0 }, // 3
    { x: 100, z: -80, flags: 0 }, // 4
    { x: 0, z: 200, flags: 0 }, // 5 (nepoužitý)
    { x: 0, z: 210, flags: 0 }, // 6 (nepoužitý)
    { x: 200, z: 80, flags: 0 }, // 7
    { x: 300, z: 0, flags: 0 }, // 8
    { x: 0, z: 30, flags: NODE.GIVE_WAY }, // 9
    { x: 0, z: 120, flags: 0 }, // 10
    { x: -100, z: 0, flags: 0 }, // 11
  ];
  const ways = [
    { id: 1, cls: C('primary'), lanes: 2, speed: 50, w: 10, flags: WAY.AI, surf: 0, name: 0 },
    { id: 2, cls: C('residential'), lanes: 2, speed: 50, w: 7, flags: WAY.AI, surf: 0, name: 1 },
    { id: 3, cls: C('residential'), lanes: 1, speed: 50, w: 7, flags: WAY.AI | WAY.ONEWAY, surf: 0, name: 2 },
  ];
  const e = (a: number, b: number, way = 0, flags = CAR2) => ({ a, b, way, flags, shape: [] as number[] });
  const edges = [
    e(0, 1), e(1, 2), e(2, 8), e(0, 11),
    e(1, 3, 1), e(0, 9, 1), e(9, 10, 1),
    e(1, 4, 2, EDGE.CAR_F | EDGE.FOOT), // 1 → 4
    e(2, 7, 2, EDGE.CAR_B | EDGE.FOOT), // 7 → 2
  ].sort((p, q) => p.a - q.a || p.b - q.b);
  return { names: ['Hlavní', 'Vedlejší', 'Jednosměrná'], ways, nodes, edges };
}

function setup() {
  const g = new RoadGraph(decodeRoads(encodeRoads(graph())));
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  const all = Array.from({ length: g.nodeCount }, (_, i) => i);
  return { g, edge, all };
}

const of = (list: SignPlace[], kind: string) => list.filter((s) => s.kind === kind);
/** jednotkový směr líce značky */
const facing = (s: SignPlace) => ({ x: Math.sin(s.h), z: Math.cos(s.h) });

function crossing(edges: number[], ctrl: number): Crossing {
  return {
    id: 0, node: 0, tile: '0,0', x: 50, z: 0, ax: 0, az: 1, half: 5 + 1.1, hw: 5, ctrl, group: 0, edges, tram: false, ai: true,
    alive: true, peds: [], waiting: 0, danger: false, carWait: 0, holdUntil: 0, pedStamp: -1, carStamp: -1,
  };
}

describe('značky přednosti', () => {
  it('P4 z OSM uzlu stojí vpravo a hledí proti jízdě ke křižovatce; odvozená se v jeho blízkosti nezdvojí', () => {
    const { g, all } = setup();
    const gw = of(placeSigns(g, all, [], () => false), 'giveWay');
    const tagged = gw.filter((s) => Math.abs(s.x - (3.5 + SIGN_KERB)) < 0.01 && Math.abs(s.z - 30) < 0.01);
    expect(tagged).toHaveLength(1);
    // vozidla jedou k severu (−z), líc hledí na jih (k nim)
    expect(facing(tagged[0]).z).toBeCloseTo(1);
    // u uzlu 0 už žádná další P4
    expect(gw.filter((s) => Math.hypot(s.x, s.z) < 40)).toHaveLength(1);
  });

  it('vedlejší silnice do hlavní dostane P4, hlavní P2; jednosměrka od křižovatky P4 nemá', () => {
    const { g, all } = setup();
    const list = placeSigns(g, all, [], () => false);
    const gw1 = of(list, 'giveWay').filter((s) => Math.abs(s.x - 100) < 10);
    expect(gw1).toHaveLength(1);
    // na příjezdu od jihu (z > 0) jedou vozidla na sever: vpravo = na východ od osy, líc na jih
    expect(gw1[0].z).toBeGreaterThan(0);
    expect(gw1[0].x).toBeCloseTo(100 + 3.5 + SIGN_KERB, 1);
    expect(facing(gw1[0]).z).toBeCloseTo(1);
    // P2 na obou příjezdech hlavní silnice k uzlu 1, vpravo od jízdy
    const p2 = of(list, 'mainRoad').filter((s) => Math.abs(s.x - 100) < 40);
    expect(p2).toHaveLength(2);
    for (const s of p2) expect(Math.sign(s.x - 100) * facing(s).x).toBeGreaterThan(0.9); // hledí k přijíždějícím
  });

  it('se semaforem v křižovatce se přednost značkami neurčuje', () => {
    const { g, all } = setup();
    const list = placeSigns(g, all, [], (n) => n === 1);
    expect(of(list, 'giveWay').filter((s) => Math.abs(s.x - 100) < 10)).toHaveLength(0);
    expect(of(list, 'mainRoad').filter((s) => Math.abs(s.x - 100) < 40)).toHaveLength(0);
  });
});

describe('světla chodeckých semaforů', () => {
  it('svítí jen tam, kde sloupek po sloučení blízkých semaforů opravdu stojí', () => {
    const { g, edge } = setup(), a = crossing([edge(0, 1)], 1), b = { ...a, id: 1, x: a.x + 2 };
    const posts = of(placeSigns(g, [], [a, b], () => false), 'pedSignal'), poses = [a, b].flatMap((c) => pedSignalPoses(c));
    expect(poses).toHaveLength(4);
    expect(posts).toHaveLength(2);
    expect(onPosts(poses, posts)).toHaveLength(2);
    expect(onPosts(poses, posts.map((p) => ({ ...p, x: Math.fround(p.x), z: Math.fround(p.z) })))).toHaveLength(2);
    // sloupek odsunutý za koleje si světlo vezme s sebou, na protějším konci zůstane
    const moved = posts.map((p, i) => (i ? p : { ...p, z: p.z - Math.cos(p.h) * 6 }));
    expect(onPosts(poses.slice(0, 2), moved).map((p) => p.z)).toEqual(moved.map((p) => p.z));
  });
});

describe('výška sloupků u víceúrovňových silnic', () => {
  it('nejdřív najde podpěry a pak slučuje jen značky ve stejném patře', () => {
    const { g, edge } = setup();
    const a = { ...crossing([edge(0, 1)], 3), node: 1 };
    const b = { ...a, node: 2 };
    const marks = placeSigns(g, [], [a, b], () => false, undefined, s => s.crossing!.node === 1 ? 3 : 7);
    expect(marks.map(s => s.y)).toEqual([3, 3, 7, 7]);
    const supported = placeSigns(g, [], [a, b], () => false, undefined, s => s.crossing!.node === 1 ? null : 7);
    expect(supported.map(s => s.crossing!.node)).toEqual([2, 2]);
  });

  it('čočky na dvou souosých sloupcích mají výšku svého přechodu', () => {
    const { edge } = setup();
    const [pose] = pedSignalPoses(crossing([edge(0, 1)], 3));
    const poses = [{ ...pose, node: 1 }, { ...pose, node: 2 }];
    const posts = [{ ...poses[1], y: 7 }, { ...poses[0], y: 3 }];
    expect(onPosts(poses, posts).map(p => [p.node, p.y])).toEqual([[1, 3], [2, 7]]);
    expect(onPosts(poses, posts.slice(0, 1)).map(p => p.node)).toEqual([2]);
  });

  const collision = {
    streetAt: () => ({ y: 3, bridge: false, water: false, level: 0 }),
    standAt: () => 3,
    bridges: {
      roadDeckAt: (_x: number, z: number, id: number) => id === 1 && z === 0 ? 7 : null,
      deckAt: (_x: number, z: number, max = Infinity) => max >= 12 ? 12 : max >= 7 && z < 5 ? 7 : null,
    },
  };

  it('na desce vybírá patro řízené hrany a mimo desku sloupek vynechá', () => {
    const { g, edge } = setup();
    const road = { edge: edge(0, 1), x: 25, z: 0, s: 25 };
    expect(roadSignHeight(g.d, road, { x: 25, z: 4 }, collision, 12)).toBe(7);
    expect(roadSignHeight(g.d, road, { x: 25, z: 6 }, collision, 12)).toBeNull();
    expect(roadSignHeight(g.d, { ...road, edge: edge(1, 3) }, { x: 25, z: 4 }, collision, 12)).toBe(3);
  });

  it('použije společnou mostovku bez ID jen pro hranu vedenou po mostě', () => {
    const { g, edge } = setup();
    const e = edge(0, 1), road = { edge: e, x: 25, z: 0, s: 25 };
    const shared = { ...collision, bridges: { ...collision.bridges, roadDeckAt: () => null } };
    const post = { x: 25, z: 4 };
    expect(roadSignHeight(g.d, road, post, shared, 12)).toBe(3);
    g.d.edges.flags[e] |= EDGE.BRIDGE;
    expect(roadSignHeight(g.d, road, post, shared, 12)).toBe(12);
  });

  it('v tunelu bere výšku u sloupku z nivelety trouby i uvnitř výřezu portálu', () => {
    const { g, edge } = setup();
    const e = edge(0, 1);
    g.d.tunnels = new Map([[e, { tube: 1, s0: 0, s1: 100, y0: -8, y1: -3, g0: 0.05, g1: 0.05 }]]);
    expect(roadSignHeight(g.d, { edge: e, x: 20, z: 0, s: 20 }, { x: 25, z: 4 }, collision, 12, true)).toBeCloseTo(-6.75);
  });
});

describe('jednosměrky', () => {
  it('IP4b na vjezdu (vpravo, líc proti jízdě), B2 na výjezdu (vpravo pro vjíždějící, líc k nim)', () => {
    const { g, all } = setup();
    const list = placeSigns(g, all, [], () => false);
    const ow = of(list, 'oneWay');
    expect(ow).toHaveLength(1);
    // jízda od uzlu 1 na sever (−z): vpravo = východ, líc na jih
    expect(ow[0].x).toBeCloseTo(100 + 3.5 + SIGN_KERB, 1);
    expect(ow[0].z).toBeLessThan(0);
    expect(facing(ow[0]).z).toBeCloseTo(1);
    const ne = of(list, 'noEntry');
    expect(ne).toHaveLength(1);
    // vjíždějící by jeli od uzlu 2 na jih (+z): vpravo = západ, líc na sever (ke křižovatce)
    expect(ne[0].x).toBeCloseTo(200 - 3.5 - SIGN_KERB, 1);
    expect(ne[0].z).toBeGreaterThan(0);
    expect(facing(ne[0]).z).toBeCloseTo(-1);
  });
});

describe('přechody', () => {
  it('nesemaforový přechod: oboustranná IP6 u obrubníku na obou stranách, před přechodem pro jízdu vpravo', () => {
    const { g, edge } = setup();
    const list = placeSigns(g, [], [crossing([edge(0, 1)], -1)], () => false);
    const ip6 = of(list, 'crossing');
    expect(ip6).toHaveLength(2);
    const south = ip6.find((s) => s.z > 0)!, north = ip6.find((s) => s.z < 0)!;
    expect(south.z).toBeCloseTo(5 + SIGN_KERB, 2);
    // jižní okraj má vpravo jízda na východ: značka stojí západně od přechodu a hledí na západ
    expect(south.x).toBeCloseTo(50 - CROSSING_SHIFT, 2);
    expect(facing(south).x).toBeCloseTo(-1);
    expect(north.x).toBeCloseTo(50 + CROSSING_SHIFT, 2);
    expect(facing(north).x).toBeCloseTo(1);
  });

  it('semaforový přechod: chodecké semafory na obou koncích hledí přes silnici', () => {
    const { g, edge } = setup();
    const c = crossing([edge(0, 1)], 3);
    const list = placeSigns(g, [], [c], () => false);
    expect(of(list, 'crossing')).toHaveLength(0);
    const ps = of(list, 'pedSignal');
    expect(ps).toHaveLength(2);
    for (const s of ps) expect(Math.sign(s.z) * facing(s).z).toBeCloseTo(-1); // k protějšímu konci
    expect(pedSignalPoses(c)).toEqual(ps.map(({ x, z, h }) => ({ x, z, h })));
  });

  it('výšku semaforu vybírá podle přechodu na prostřední desce i pod oběma deskami', () => {
    const { g, edge } = setup();
    const lower = crossing([edge(0, 1)], 3), middle = crossing([edge(1, 3)], 3);
    g.d.edges.flags[middle.edges[0]] |= EDGE.BRIDGE;
    const p = { x: 100, z: 4 };
    const collision = {
      streetAt: () => ({ y: 3, bridge: false, water: false, level: 0 }),
      standAt: () => 3,
      bridges: {
        roadDeckAt: (_x: number, _z: number, id: number) => id === 2 ? 7 : null,
        deckAt: (x: number, z: number, max = Infinity) => {
          expect([x, z].every(Number.isFinite)).toBe(true);
          return max >= 12 ? 12 : max >= 7 ? 7 : null;
        },
      },
    };
    expect(pedSignalHeight(g.d, middle, p, collision, 3)).toBe(7);
    expect(pedSignalHeight(g.d, lower, p, collision, 3)).toBe(3);
    const shared = {
      ...collision,
      streetAt: () => ({ y: 7, bridge: true, water: false, level: 0 }),
      bridges: { ...collision.bridges, roadDeckAt: () => null },
    };
    expect(pedSignalHeight(g.d, middle, p, shared, 3)).toBe(7);
    expect(pedSignalHeight(g.d, lower, p, shared, 3)).toBe(3);
  });

  it('v obytné zóně se přechod neznačí', () => {
    const g = new RoadGraph(decodeRoads(encodeRoads({ ...graph(), ways: graph().ways.map((w) => ({ ...w, cls: C('living_street') })) })));
    expect(placeSigns(g, [], [crossing([0], -1)], () => false)).toHaveLength(0);
  });
});

describe('modely značek', () => {
  it('nápis STOP má v detailním modelu čtyři oddělená písmena', () => {
    const near = signMeshes(0)[SIGN_KINDS.indexOf('stop')];
    const far = signMeshes(1)[SIGN_KINDS.indexOf('stop')];
    const faceCounts = (mesh: typeof near) => {
      const glyphs = [0, 0, 0, 0];
      for (let i = 0; i < mesh.pos.length; i += 9) {
        if (mesh.pos[i + 2] <= 0.04 || mesh.col[i + 1] < 0.5) continue;
        const xs = [mesh.pos[i], mesh.pos[i + 3], mesh.pos[i + 6]];
        const bins = xs.map(x => Math.floor(x / 0.114 + 2));
        expect(new Set(bins).size).toBe(1);
        glyphs[bins[0]]++;
      }
      return glyphs;
    };
    expect(faceCounts(near)).toEqual([10, 6, 8, 8]);
    expect(faceCounts(far)).toEqual([0, 0, 0, 0]);
  });

  it('každý druh má plný i hrubý model s barvami; hrubý je menší a značka ≤ 120 trojúhelníků', () => {
    const near = signMeshes(0), far = signMeshes(1);
    expect(near).toHaveLength(SIGN_KINDS.length);
    SIGN_KINDS.forEach((k, i) => {
      expect(near[i].verts).toBeGreaterThan(0);
      expect(near[i].col.length).toBe(near[i].verts * 3);
      expect(far[i].verts).toBeLessThanOrEqual(near[i].verts);
      expect(near[i].verts / 3).toBeLessThanOrEqual(120);
    });
  });

  it('bílé okraje nepřidají žádné značce trojúhelníky', () => {
    // počty před okraji (#1778); povoleno je nejvýš o 3 % víc
    const before = [{ crossing: 78, giveWay: 39, stop: 80, mainRoad: 42, oneWay: 43, noEntry: 68, pedSignal: 104 }, { crossing: 18, giveWay: 11, stop: 20, mainRoad: 14, oneWay: 15, noEntry: 32, pedSignal: 32 }];
    for (const lod of [0, 1] as const) SIGN_KINDS.forEach((k, i) => expect(signMeshes(lod)[i].verts / 3, `${k} ${lod}`).toBeLessThanOrEqual(before[lod][k] * 1.03));
  });

  it('terče P4, B2 a IP4b mají bílý vnější okraj v obou modelech, STOP zblízka', () => {
    const rim = (kind: (typeof SIGN_KINDS)[number], lod: 0 | 1) => {
      const m = signMeshes(lod)[SIGN_KINDS.indexOf(kind)];
      // nejvyšší nebo nejnižší bod líce (mimo žlutozelený rám) patří bílé barvě
      let best = -1, white = false;
      for (let i = 0; i < m.pos.length; i += 3) {
        if (m.nrm[i + 2] < 0.99 || m.pos[i + 2] < 0.0349) continue;
        const r = Math.hypot(m.pos[i], m.pos[i + 1] - 2.45), light = m.col[i] > 0.5 && m.col[i + 1] > 0.5 && m.col[i + 2] > 0.5;
        if (r > best + 1e-6) { best = r; white = light; }
      }
      return white;
    };
    for (const k of ['giveWay', 'noEntry', 'oneWay'] as const) for (const lod of [0, 1] as const) expect(rim(k, lod), `${k} ${lod}`).toBe(true);
    expect(rim('stop', 0)).toBe(true);
  });

  it('tabule je nad hlavou chodce a líc hledí do +z', () => {
    for (const k of SIGN_KINDS) {
      if (k === 'pedSignal') continue;
      const g = signGeometry(k);
      const p = g.getAttribute('position'), n = g.getAttribute('normal');
      let minPlate = Infinity, front = 0;
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(n.getZ(i)) > 0.99 && Math.abs(p.getX(i)) > 0.04) { minPlate = Math.min(minPlate, p.getY(i)); if (n.getZ(i) > 0 && p.getZ(i) > 0) front++; }
      }
      expect(minPlate).toBeGreaterThan(2.0);
      expect(front).toBeGreaterThan(0);
    }
  });
});

// Hrany: 0: (0,0)->(30,0) rovná, 1: (30,0)->(30,40) rovná, 2: (0,0)->(10,0)->(30,40) s lomem.
const signRaw = {
  nodes: { x: [0, 30, 30], z: [0, 0, 40], flags: [0, 0, 0] },
  edges: { a: [0, 1, 0], b: [1, 2, 2], shapeStart: [0, 0, 0, 1], way: [0, 0, 0], len: [30, 40, 50] },
  shape: [10, 0],
  ways: { cls: [C('residential')] },
};
const signData = signRaw as unknown as RoadGraphData;

describe('signs tierOf, pointFrom a crossingSigned', () => {
  it('tierOf řadí třídy silnic pro přednost a neznámé nechává na nule', () => {
    expect(tierOf(C('motorway'))).toBe(4);
    expect(tierOf(C('trunk'))).toBe(4);
    expect(tierOf(C('primary'))).toBe(4);
    expect(tierOf(C('secondary'))).toBe(3);
    expect(tierOf(C('tertiary'))).toBe(2);
    expect(tierOf(C('unclassified'))).toBe(1);
    expect(tierOf(C('residential'))).toBe(1);
    expect(tierOf(C('primary_link'))).toBe(3);
    expect(tierOf(C('secondary_link'))).toBe(2);
    expect(tierOf(C('tertiary_link'))).toBe(1);
    expect(tierOf(C('trunk_link'))).toBe(3);
    expect(tierOf(C('living_street'))).toBe(0);
    expect(tierOf(C('service'))).toBe(0);
    expect(tierOf(-1)).toBe(0);
    expect(tierOf(9999)).toBe(0);
    expect(MIN_EDGE).toBe(12);
    expect(PED_SIGNAL_SHIFT).toBe(2.2);
  });

  it('pointFrom jde po rovné hraně od obou uzlů se správným směrem', () => {
    const fwd = pointFrom(signData, 0, 0, 10);
    expect(fwd.x).toBeCloseTo(10, 10);
    expect(fwd.z).toBeCloseTo(0, 10);
    expect(fwd.h).toBeCloseTo(Math.PI / 2, 10);
    const back = pointFrom(signData, 0, 1, 10);
    expect(back.x).toBeCloseTo(20, 10);
    expect(back.z).toBeCloseTo(0, 10);
    expect(back.h).toBeCloseTo(-Math.PI / 2, 10);
  });

  it('pointFrom na začátku vrací uzel a za koncem hrany zůstane v koncovém bodě', () => {
    const start = pointFrom(signData, 0, 0, 0);
    expect(start.x).toBe(0);
    expect(start.z).toBe(0);
    const beyond = pointFrom(signData, 0, 0, 999);
    expect(beyond.x).toBe(30);
    expect(beyond.z).toBe(0);
    expect(beyond.h).toBeCloseTo(Math.PI / 2, 10);
  });

  it('pointFrom na hraně s lomem interpoluje po tvaru v obou směrech', () => {
    const fwd = pointFrom(signData, 2, 0, 15);
    expect(fwd.x).toBeCloseTo(12.236067977, 6);
    expect(fwd.z).toBeCloseTo(4.472135955, 6);
    expect(fwd.h).toBeCloseTo(0.463647609, 6);
    const back = pointFrom(signData, 2, 2, 5);
    expect(back.x).toBeCloseTo(27.763932023, 6);
    expect(back.z).toBeCloseTo(35.527864045, 6);
    expect(back.h).toBeCloseTo(-2.677945045, 6);
  });

  it('crossingSigned značení chce na běžných silnicích, ne v obytné či pěší zóně a na služební cestě', () => {
    const crossing = { node: 0, edges: [0] } as unknown as Crossing;
    signRaw.ways.cls[0] = C('residential');
    expect(crossingSigned(signData, crossing)).toBe(true);
    signRaw.ways.cls[0] = C('primary');
    expect(crossingSigned(signData, crossing)).toBe(true);
    signRaw.ways.cls[0] = C('service');
    expect(crossingSigned(signData, crossing)).toBe(true);
    signRaw.ways.cls[0] = C('living_street');
    expect(crossingSigned(signData, crossing)).toBe(false);
    signRaw.ways.cls[0] = C('pedestrian');
    expect(crossingSigned(signData, crossing)).toBe(false);
    signRaw.ways.cls[0] = C('service_minor');
    expect(crossingSigned(signData, crossing)).toBe(false);
  });

  it('místo pro přecházení bez zebry nemá ani značky', () => {
    signRaw.ways.cls[0] = C('residential');
    signRaw.nodes.flags[0] = NODE.CROSSING | NODE.UNMARKED;
    expect(crossingSigned(signData, { node: 0, edges: [0] } as unknown as Crossing)).toBe(false);
    signRaw.nodes.flags[0] = 0;
  });

  it('crossingSigned bez hran přechodu vrací false', () => {
    expect(crossingSigned(signData, { edges: [] } as unknown as Crossing)).toBe(false);
  });
});

describe('značky a domy', () => {
  // vozovka končí v x = 0, značka stojí v SIGN_KERB od ní, dům (i s podloubím) začíná v x = face
  const at = (face: number) => signFit(setup().g, null, (x) => x > face)(SIGN_KERB, 0, 1, 0, 0.35);
  it('u úzkého chodníku ustoupí k obrubníku, aby do domu nezasahovala ani tabule', () => {
    expect(at(2)).toEqual({ x: SIGN_KERB, z: 0 });
    const p = at(0.7)!;
    expect(p.x + 0.35).toBeLessThanOrEqual(0.7);
    expect(p.x).toBeGreaterThanOrEqual(0.2);
  });
  it('kde místo není, se vynechá, v podloubí nestojí', () => {
    expect(at(0.1)).toBeNull();
    expect(at(0.5)).toBeNull();
  });

  it('sloupek vedle ulice zvednuté nad náplavku ustoupí na ni nebo podél ní, nikdy do vozovky', () => {
    // ulice 6 m nad zemí končí v x = 5, směr od vozovky je +x; `deck` = v místě je mostovka, o které zvednutá ulice neví
    const put = ({ free = () => true, h = 6, deck = false }: { free?: (x: number, z: number) => boolean; h?: number; deck?: boolean } = {}) => {
      const up = (x: number) => x < 5 ? h : 0;
      return onStreet((x, z) => ({ x, z }), { standAt: up, streetAbove: up, topAt: (x) => deck ? h : up(x) }, free)(6, 0, 1, 0, 0.2);
    };
    const p = put()!; expect(p.x).toBeLessThan(5); expect(p.x).toBeGreaterThan(4.5); expect(p.z).toBeCloseTo(0);
    // u kraje je hned vozovka, volno je až o 3 m vedle; bez volného místa se sloupek vynechá
    const q = put({ free: (_x, z) => z > 3 })!; expect(q.z).toBeGreaterThan(3); expect(q.z).toBeLessThan(3.5); expect(q.x).toBeLessThan(5);
    expect(put({ free: () => false })).toBeNull();
    // o málo níž zůstane; na mostovce, na zemi a u nízkého obrubníku se nehne
    for (const same of [put({ free: () => false, h: 1.5 }), put({ deck: true }), put({ h: 0 }), put({ h: 0.5 })]) expect(same).toEqual({ x: 6, z: 0 });
  });
});
