// Příprava silničního grafu mimo hlavní vlákno (#89): řadiče semaforů přes mřížku (shodně s porovnáním každý
// s každým), index grafu jako CSR (shodně s dřívější mapou buněk), uzly přechodů po dlaždicích a předání z workeru.
import { readRoads } from '../../tools/lib/road-files.mjs';
import { describe, it, expect } from 'vitest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, NODE, WAY, type RoadGraphData, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { signalStops, nodeStats, assignControllers, packStops, unpackStops, prepareSignals, crossingStops, type SignalStop } from '../../src/roads/signals';
import { crossingTiles, tileOf, CrossingIndex } from '../../src/roads/crossings';
import { prepareRoads, packRoadsPrep, unpackRoadsPrep } from '../../src/roads/roadsPrep';

/** deterministický generátor */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** náhodná mřížka ulic přes několik dlaždic (i záporné souřadnice) se semafory, přechody a tvary hran */
function randomGraph(seed: number, k = 24): RoadGraphInput {
  const r = rng(seed);
  const nodes: RoadGraphInput['nodes'] = [];
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
    nodes.push({ x: -700 + i * 60 + (r() - 0.5) * 30, z: -650 + j * 55 + (r() - 0.5) * 30, flags: r() < 0.25 ? NODE.CROSSING : 0 });
  }
  const C = (n: string) => ROAD_CLASSES.indexOf(n);
  const ways = [
    { id: 1, cls: C('primary'), lanes: 4, speed: 50, w: 14, flags: WAY.AI, surf: 0, name: 0 },
    { id: 2, cls: C('residential'), lanes: 2, speed: 30, w: 7, flags: WAY.AI, surf: 0, name: -1 },
    { id: 3, cls: C('service_minor'), lanes: 1, speed: 20, w: 4, flags: 0, surf: 0, name: -1 },
  ];
  const edges: RoadGraphInput['edges'] = [];
  const add = (a: number, b: number) => {
    const way = Math.floor(r() * 3);
    let flags = r() < 0.15 ? EDGE.CAR_F : EDGE.CAR_F | EDGE.CAR_B;
    if (r() < 0.3) flags |= EDGE.SIG_B;
    if (r() < 0.3) flags |= EDGE.SIG_A;
    const shape: number[] = [];
    if (r() < 0.5) { const t = r(); shape.push(nodes[a].x + (nodes[b].x - nodes[a].x) * t + (r() - 0.5) * 12, nodes[a].z + (nodes[b].z - nodes[a].z) * t + (r() - 0.5) * 12); }
    edges.push({ a, b, way, flags, shape });
  };
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
    const n = j * k + i;
    if (i + 1 < k) add(n, n + 1);
    if (j + 1 < k) add(n, n + k);
  }
  edges.sort((p, q) => p.a - q.a || p.b - q.b);
  return { names: ['Hlavní'], ways, nodes, edges };
}

const graphOf = (seed: number) => decodeRoads(encodeRoads(randomGraph(seed)));

/** původní sdružování do řadičů (každý s každým), reference */
function assignControllersRef(stops: SignalStop[], d: RoadGraphData): void {
  const nodes = [...new Set(stops.map((s) => s.node))].sort((a, b) => a - b);
  const ctrlOf = new Map<number, number>();
  for (const n of nodes) {
    if (ctrlOf.has(n)) continue;
    const queue = [n];
    ctrlOf.set(n, n);
    while (queue.length) {
      const u = queue.pop()!;
      for (const v of nodes) {
        if (ctrlOf.has(v)) continue;
        if (Math.hypot(d.nodes.x[u] - d.nodes.x[v], d.nodes.z[u] - d.nodes.z[v]) < 45) { ctrlOf.set(v, n); queue.push(v); }
      }
    }
  }
  const axis = new Map<number, number>();
  for (const s of [...stops].sort((a, b) => a.node - b.node || a.edge - b.edge || Number(b.forward) - Number(a.forward))) {
    const c = ctrlOf.get(s.node)!;
    s.ctrl = c;
    if (!axis.has(c)) axis.set(c, s.h);
    let diff = Math.abs((((s.h - axis.get(c)!) % Math.PI) + Math.PI) % Math.PI);
    if (diff > Math.PI / 2) diff = Math.PI - diff;
    s.group = diff < Math.PI / 4 ? 0 : 1;
  }
}

/** původní index buněk hran (mapa buňka → hrany), reference pro edgesNear */
function edgesNearRef(g: RoadGraph, x: number, z: number, r: number): number[] {
  const d = g.d, CELL = 50;
  let x0 = Infinity, z0 = Infinity;
  for (let n = 0; n < d.nodes.x.length; n++) { x0 = Math.min(x0, d.nodes.x[n]); z0 = Math.min(z0, d.nodes.z[n]); }
  const gx0 = x0 - CELL, gz0 = z0 - CELL;
  const cells = new Map<string, number[]>();
  for (let e = 0; e < g.edgeCount; e++) {
    const seen = new Set<string>();
    g.forEachSeg(e, (ax, az, bx, bz) => {
      for (let j = Math.floor((Math.min(az, bz) - gz0) / CELL); j <= Math.floor((Math.max(az, bz) - gz0) / CELL); j++)
        for (let i = Math.floor((Math.min(ax, bx) - gx0) / CELL); i <= Math.floor((Math.max(ax, bx) - gx0) / CELL); i++) {
          const k = `${i},${j}`;
          if (seen.has(k)) continue;
          seen.add(k);
          let a = cells.get(k);
          if (!a) { a = []; cells.set(k, a); }
          a.push(e);
        }
    });
  }
  const out: number[] = [], seen = new Set<number>();
  for (let j = Math.floor((z - r - gz0) / CELL); j <= Math.floor((z + r - gz0) / CELL); j++)
    for (let i = Math.floor((x - r - gx0) / CELL); i <= Math.floor((x + r - gx0) / CELL); i++)
      for (const e of cells.get(`${i},${j}`) ?? []) if (!seen.has(e)) { seen.add(e); out.push(e); }
  return out;
}

describe('řadiče semaforů přes mřížku', () => {
  it('stejné řadiče a skupiny fází jako porovnání každý s každým (náhodné grafy)', () => {
    for (const seed of [1, 2, 3, 7]) {
      const d = graphOf(seed);
      const { carDegree, nodeWidth } = nodeStats(d);
      const stops = signalStops(d, carDegree, nodeWidth);
      expect(stops.length).toBeGreaterThan(50);
      const ref = stops.map((s) => ({ ...s, ctrl: -1, group: 0 as 0 | 1 }));
      assignControllersRef(ref, d);
      expect(stops.map((s) => [s.ctrl, s.group])).toEqual(ref.map((s) => [s.ctrl, s.group]));
      // aspoň některé řadiče sdružují víc uzlů (test není triviální)
      const perCtrl = new Map<number, Set<number>>();
      for (const s of stops) (perCtrl.get(s.ctrl) ?? perCtrl.set(s.ctrl, new Set()).get(s.ctrl)!).add(s.node);
      expect([...perCtrl.values()].some((v) => v.size > 2)).toBe(true);
    }
  });

  it('id řadiče je nejmenší uzel skupiny, uzly přesně na hranici 45 m se nespojí', () => {
    const d = graphOf(5);
    const stops: SignalStop[] = [10, 11, 12].map((node) => ({ edge: 0, forward: true, node, s: 0, x: 0, z: 0, h: 0, u0: 0, u1: 0, ctrl: -1, group: 0 }));
    d.nodes.x[10] = 0; d.nodes.z[10] = 0;
    d.nodes.x[11] = 44.9; d.nodes.z[11] = 0;
    d.nodes.x[12] = 44.9 + 45; d.nodes.z[12] = 0;
    assignControllers(stops, d);
    expect(stops.map((s) => s.ctrl)).toEqual([10, 10, 12]);
  });
});

describe('index grafu (CSR)', () => {
  it('edgesNear vrací stejné hrany ve stejném pořadí jako dřívější mapa buněk', () => {
    const g = new RoadGraph(graphOf(4));
    const r = rng(99);
    for (let q = 0; q < 60; q++) {
      const x = -700 + r() * 1400, z = -650 + r() * 1300, rad = 20 + r() * 200;
      expect(g.edgesNear(x, z, rad)).toEqual(edgesNearRef(g, x, z, rad));
    }
  });

  it('dotaz mimo mřížku nic nevrací a nespadne', () => {
    const g = new RoadGraph(graphOf(4));
    expect(g.edgesNear(1e5, 1e5, 50)).toEqual([]);
    expect(g.nearest(-1e4, 0, 'car', 100)).toBeNull();
  });
});

describe('uzly přechodů po dlaždicích', () => {
  it('shodné se seskupením přes tileOf, uzly vzestupně', () => {
    const d = graphOf(6);
    const t = crossingTiles(d);
    const ref = new Map<string, number[]>();
    for (let n = 0; n < d.nodes.x.length; n++) {
      if (!(d.nodes.flags[n] & NODE.CROSSING)) continue;
      const k = tileOf(d.nodes.x[n], d.nodes.z[n]);
      (ref.get(k) ?? ref.set(k, []).get(k)!).push(n);
    }
    expect(t.keys.length).toBeGreaterThan(3); // graf zasahuje do záporných i kladných dlaždic
    expect(new Set(t.keys)).toEqual(new Set(ref.keys()));
    t.keys.forEach((k, i) => expect([...t.nodes.subarray(t.start[i], t.start[i + 1])]).toEqual(ref.get(k)));
  });

  it('index přechodů z předpočítaných dlaždic je stejný jako bez nich', () => {
    const d = graphOf(6);
    const g = new RoadGraph(d);
    const p = prepareSignals(d);
    const a = new CrossingIndex(g, p.carDegree, p.stops), b = new CrossingIndex(g, p.carDegree, p.stops, crossingTiles(d));
    for (const k of crossingTiles(d).keys) { a.ensureTile(k); b.ensureTile(k); }
    const sig = (i: CrossingIndex) => i.list.map((c) => [c.node, c.tile, c.ctrl, c.group, c.edges.join()]);
    expect(sig(b)).toEqual(sig(a));
  });
});

describe('předání z workeru', () => {
  it('stopčáry přežijí zabalení do pole beze změny', () => {
    const d = graphOf(8);
    const { stops } = prepareSignals(d);
    expect(unpackStops(packStops(stops))).toEqual(stops);
  });

  it('zpráva workeru jde přenést (transfer bez duplicit) a po rozbalení odpovídá přípravě na místě', () => {
    const buf = encodeRoads(randomGraph(9));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    const local = prepareRoads({ buf: ab.slice(0), levels: undefined });
    const { msg, transfer } = packRoadsPrep(prepareRoads({ buf: ab.slice(0), levels: undefined }));
    expect(new Set(transfer).size).toBe(transfer.length);
    const got = unpackRoadsPrep(structuredClone(msg, { transfer }));
    // po přenosu jsou zdrojová pole odpojená (opravdu se přenesla, nekopírovala)
    expect(msg.d.nodes.x.length).toBe(0);
    expect(msg.index.cellEdge.length).toBe(0);
    const strip = (p: typeof local) => ({ ...p, ms: null });
    expect(strip(got)).toEqual(strip(local));
    // graf nad předaným indexem se chová stejně
    const g1 = new RoadGraph(got.d, got.index), g2 = new RoadGraph(local.d);
    expect(g1.edgesNear(0, 0, 150)).toEqual(g2.edgesNear(0, 0, 150));
    expect([...g1.adjEdge]).toEqual([...g2.adjEdge]);
  });
});

describe('roads.bin Prahy', () => {
  it('řadiče a skupiny fází všech semaforů stejné jako dřív (porovnání každý s každým)', () => {
    const d = readRoads();
    const stops = crossingStops(prepareSignals(d));
    expect(stops.length).toBeGreaterThan(1000);
    const ref = stops.map((s) => ({ ...s, ctrl: -1, group: 0 as 0 | 1 }));
    assignControllersRef(ref, d);
    let diff = 0;
    for (let i = 0; i < stops.length; i++) if (stops[i].ctrl !== ref[i].ctrl || stops[i].group !== ref[i].group) diff++;
    expect(diff).toBe(0);
  }, 30_000);

  it('vynechaná vnitřní stopčára nezmění fázi ostatních stopčar ani přechodů a žádný nepřijde o semafor (#219)', () => {
    const d = readRoads(), p = prepareSignals(d), g = new RoadGraph(d);
    expect(p.innerStops.length).toBeGreaterThan(400);
    const every = signalStops(d, p.carDegree, p.nodeWidth, undefined, new Set());
    expect(crossingStops(p)).toEqual(every);
    // přechody počítané ze všech stopčar jako před vynecháním
    const phases = (stops: SignalStop[]) => {
      const idx = new CrossingIndex(g, p.carDegree, stops), out = new Map<number, string>();
      const t = crossingTiles(d);
      for (let i = 0; i < t.keys.length; i++) { idx.ensureTile(t.keys[i]); for (const c of idx.unloadTile(t.keys[i])) out.set(c.node, `${c.ctrl}/${c.group}`); }
      return out;
    };
    const now = phases(crossingStops(p));
    expect(now).toEqual(phases(every));
    // přechod s vlastní vnitřní stopčárou drží její řadič a skupinu
    for (const s of p.innerStops) {
      const at = now.get(s.node), own = every.filter((o) => o.node === s.node);
      if (at && p.carDegree[s.node] < 3) expect(own.map((o) => `${o.ctrl}/${o.group}`)).toContain(at);
    }
    const without = phases(p.stops);
    let lost = 0, flipped = 0;
    for (const [n, v] of now) { const w = without.get(n)!; if (v !== w) { if (w.startsWith('-1')) lost++; else flipped++; } }
    expect(lost).toBeGreaterThan(0);
    expect(flipped).toBeGreaterThan(0);
  }, 30_000);
});
