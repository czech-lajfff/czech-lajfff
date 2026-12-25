// Přechody pro chodce: index ze silničního grafu (src/roads/crossings.ts), rozhodnutí chodce (src/city/pedLogic.ts)
// a přednost aut (src/roads/trafficLogic.ts).
import { describe, it, expect } from 'vitest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, NODE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { signalStops, nodeStats, greenLeft, stopOffset, PHASE } from '../../src/roads/signals';
import { CrossingIndex, CROSS_ZONE, type Crossing } from '../../src/roads/crossings';
import { carThreat, tramThreat, signalEntry, holdForQueue, cutPolyline, projectOnPolyline, curveChords, PED_BRAKE } from '../../src/city/pedLogic';
import { scanCrossings, pedBlocksLane, crossingBlocks, idmAccel, clampAccel, laneOffset, type XAhead } from '../../src/roads/trafficLogic';

const C = (name: string) => ROAD_CLASSES.indexOf(name);
const CAR2 = EDGE.CAR_F | EDGE.CAR_B | EDGE.FOOT;

/**
 * Silnice západ–východ (z = 0) a příčná sever–jih v x = 200:
 *   0 ——— 1 ——— 2 ——— 3 (křižovatka, přechod s cestou přechodu napříč severojižní silnicí)
 *         ┆ cesta přechodu 6–1–7   2 = semaforový přechod bez cesty přechodu (stopčáry z obou stran)
 */
function graph(id = 10): RoadGraphInput {
  const nodes = [
    { x: 0, z: 0, flags: 0 }, // 0
    { x: 50, z: 0, flags: NODE.CROSSING }, // 1
    { x: 100, z: 0, flags: NODE.CROSSING | NODE.SIGNAL_CROSSING }, // 2
    { x: 200, z: 0, flags: NODE.CROSSING }, // 3 křižovatka
    { x: 200, z: -100, flags: 0 }, // 4
    { x: 200, z: 100, flags: 0 }, // 5
    { x: 50, z: -9, flags: 0 }, // 6 konec cesty přechodu (sever)
    { x: 50, z: 9, flags: 0 }, // 7 konec cesty přechodu (jih)
    { x: 192, z: 6, flags: 0 }, // 8 cesta přechodu v křižovatce (západ)
    { x: 208, z: 6, flags: 0 }, // 9 (východ)
  ];
  const ways = [
    { id, cls: C('residential'), lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 },
    { id: id + 1, cls: C('residential'), lanes: 2, speed: 50, w: 7, flags: WAY.AI | WAY.TRAM, surf: 0, name: 1 },
    { id: id + 2, cls: C('crossing'), lanes: 0, speed: 5, w: 3, flags: 0, surf: 0, name: -1 },
  ];
  const e = (a: number, b: number, way = 0, flags = CAR2) => ({ a, b, way, flags, shape: [] as number[] });
  const edges = [
    e(0, 1), e(1, 2, 0, CAR2 | EDGE.SIG_B), e(2, 3, 0, CAR2 | EDGE.SIG_A), e(3, 4, 1), e(3, 5, 1),
    e(1, 6, 2, EDGE.FOOT), e(1, 7, 2, EDGE.FOOT), e(3, 8, 2, EDGE.FOOT), e(3, 9, 2, EDGE.FOOT),
  ].sort((p, q) => p.a - q.a || p.b - q.b);
  return { names: ['Západní', 'Příčná'], ways, nodes, edges };
}

function index(id?: number): { g: RoadGraph; idx: CrossingIndex; edge: (a: number, b: number) => number; at: (n: number) => Crossing } {
  const g = new RoadGraph(decodeRoads(encodeRoads(graph(id))));
  const { carDegree, nodeWidth } = nodeStats(g.d);
  const idx = new CrossingIndex(g, carDegree, signalStops(g.d, carDegree, nodeWidth));
  idx.ensureTile('0,0');
  const edge = (a: number, b: number) => { for (let i = 0; i < g.edgeCount; i++) if (g.d.edges.a[i] === a && g.d.edges.b[i] === b) return i; return -1; };
  const at = (n: number) => idx.list.find((c) => c.node === n)!;
  return { g, idx, edge, at };
}

describe('index přechodů', () => {
  it('najde přechody na hranách aut: osa z cesty přechodu, jinak kolmo na silnici; šířka podle vozovky', () => {
    const { idx, at } = index();
    expect(idx.list.map((c) => c.node).sort()).toEqual([1, 2, 3]);
    const c1 = at(1);
    expect(Math.abs(c1.az)).toBeCloseTo(1); // cesta přechodu vede sever–jih
    expect(c1.half).toBeCloseTo(4 + 1.1); // polovina vozovky + odstup chodníku
    const c2 = at(2);
    expect(Math.abs(c2.az)).toBeCloseTo(1); // bez cesty přechodu kolmo na silnici západ–východ
    // v křižovatce jen hrany napříč osou cesty přechodu (příčná silnice), koleje v ulici
    const c3 = at(3);
    expect(c3.edges).toHaveLength(2);
    expect(c3.tram).toBe(true);
  });

  it('Pařížská: přechod sahá od obrubníku k obrubníku, značky nestojí na asfaltu pod stáním', () => {
    expect(index(4353797).at(1).hw).toBe(6);
  });

  it('crossingsByEdge: poloha na hraně a směr jízdy a → b; řadič ze stopčáry u uzlu', () => {
    const { idx, edge, at } = index();
    const r01 = idx.byEdge.get(edge(0, 1))!;
    expect(r01).toHaveLength(1);
    expect(r01[0].s).toBeCloseTo(50);
    expect(r01[0].h).toBeCloseTo(Math.PI / 2); // jízda na východ
    expect(idx.byEdge.get(edge(1, 2))!.map((r) => r.c.node).sort()).toEqual([1, 2]);
    expect(at(1).ctrl).toBe(-1);
    expect(at(2).ctrl).toBeGreaterThanOrEqual(0);
  });

  it('stopčára semaforového přechodu leží před zebrou, ne na ní', () => {
    const { g, edge } = index();
    expect(stopOffset(2, 8, true)).toBeGreaterThanOrEqual(CROSS_ZONE + 1);
    expect(stopOffset(2, 8)).toBe(0.5);
    const { carDegree, nodeWidth } = nodeStats(g.d);
    const st = signalStops(g.d, carDegree, nodeWidth).filter((s) => s.node === 2);
    expect(st).toHaveLength(2);
    const e12 = edge(1, 2);
    const fwd = st.find((s) => s.edge === e12)!;
    expect(g.d.edges.len[e12] - fwd.s).toBeCloseTo(stopOffset(2, 8, true));
  });

  it('úklid při odpojení dlaždice: přechody z indexu ven, stav vynulován; po návratu stejné objekty', () => {
    const { idx, edge, at } = index();
    const c1 = at(1);
    c1.peds.push({ x: 50, z: 0, vx: 0, vz: 1 }); c1.waiting = 2; c1.danger = true; c1.holdUntil = 99;
    const gone = idx.unloadTile('0,0');
    expect(gone).toContain(c1);
    expect(c1.alive).toBe(false);
    expect(c1.peds).toHaveLength(0);
    expect(c1.waiting + Number(c1.danger) + c1.holdUntil).toBe(0);
    expect(idx.byEdge.size).toBe(0);
    expect(idx.near(50, 0, 50)).toHaveLength(0);
    idx.ensureTile('0,0');
    expect(at(1)).toBe(c1);
    expect(c1.alive).toBe(true);
    expect(idx.byEdge.get(edge(0, 1))![0].c).toBe(c1);
  });
});

describe('rozhodnutí chodce', () => {
  it('bezpečná mezera: auto dál než v²/(2·3,5) + 4 m neohrožuje; bližší ano, pokud před přechodem nezastaví', () => {
    const v = 14, stop = (v * v) / (2 * PED_BRAKE);
    expect(carThreat(stop + 5, v, 4.4, Infinity)).toBe(false);
    expect(carThreat(stop + 3, v, 4.4, Infinity)).toBe(true);
    // brzdí na překážku před přechodem a zastavit stihne
    expect(carThreat(stop + 3, v, 4.4, stop + 1)).toBe(false);
    // stojí těsně před přechodem (čeká) – neohrožuje; stojí na přechodu – ohrožuje; už projelo – ne
    expect(carThreat(1, 0, 4.4, 0.8)).toBe(false);
    expect(carThreat(-1, 0, 4.4, 0.5)).toBe(true);
    expect(carThreat(-(4.4 + 2 * CROSS_ZONE) - 0.1, 10, 4.4, Infinity)).toBe(false);
  });

  it('tramvaj má přednost v obou směrech jízdy, i když už je na přechodu', () => {
    // přechod napříč kolejí v x = 0 (chodec od z = −6 k z = 6, 2 m od kraje, 1,3 m/s), tramvaj jede po ose z = 0
    const east = { x: -40, z: 0, h: Math.PI / 2, speed: 8, length: 31 };
    const west = { x: 40, z: 0, h: -Math.PI / 2, speed: 8, length: 31 };
    const threat = (t: typeof east & { dwell?: number }) => tramThreat(0, -6, 0, 6, t, 2, 1.3);
    expect(threat(east)).toBe(true);
    expect(threat(west)).toBe(true);
    // vzdaluje se (střed za přechodem víc než půl délky vozu)
    expect(threat({ ...east, x: 25 })).toBe(false);
    expect(threat({ ...west, x: -25 })).toBe(false);
    // vůz stojí přes přechod
    expect(threat({ ...east, x: 5, speed: 0 })).toBe(true);
    // daleko a pomalu: chodec pás koleje přejde dřív, než vůz dojede
    expect(threat({ ...east, x: -150, speed: 5 })).toBe(false);
    // jede po souběžné koleji mimo přechod
    expect(threat({ ...east, z: 40 })).toBe(false);
  });

  it('semafor: vstup jen na zelenou, která pokryje celé přejití; konec zelené během chůze přechod neuvolní', () => {
    expect(signalEntry(12, 10, 1.3)).toBe(true);
    expect(signalEntry(5, 10, 1.3)).toBe(false);
    expect(signalEntry(0, 10, 1.3)).toBe(false);
    // zelená chodců = zelená druhé skupiny; během chůze skončí, chodec ale přechod dál blokuje auta
    const t = PHASE.green + 2; // skupina 1 právě zelenou má, skupina 0 (auta na přecházené silnici) červenou
    expect(greenLeft(t + 14, 0, 1)).toBeLessThan(10 / 1.3);
    const x = { x: 0, z: 0, ctrl: 3, waiting: 0, peds: [{ x: 0, z: 1, vx: 0, vz: -1.2 }] };
    // auto na východ (h = π/2), pravý pruh je na jihu (+z)
    expect(crossingBlocks(x, Math.PI / 2, laneOffset(8, 2, false, 0), 1.6, true)).toBe(true);
  });

  it('dlouhá fronta aut pozdrží další chodce', () => {
    expect(holdForQueue(4, 100, 0)).toBe(0);
    const h = holdForQueue(12, 100, 0);
    expect(h).toBeGreaterThan(100);
    expect(holdForQueue(0, 103, h)).toBe(h); // pozdržení doběhne i po rozjezdu fronty
  });
});

describe('přednost aut na přechodu', () => {
  const lat = laneOffset(8, 2, false, 0); // 2 m vpravo od osy

  it('obsazený pruh nebo chodec na cestě do něj blokuje; přejitý pruh ne (protisměr)', () => {
    expect(pedBlocksLane(lat, 0, lat, 1.6)).toBe(true);
    expect(pedBlocksLane(-3, 1.3, lat, 1.6)).toBe(true); // jde z protisměrné poloviny k mému pruhu
    expect(pedBlocksLane(-3, -1.3, lat, 1.6)).toBe(false); // můj pruh už přešel
    expect(pedBlocksLane(6, -1.3, lat, 1.6)).toBe(true); // vstupuje z chodníku vpravo
    // protisměrné auto: stejný chodec má opačné u i du
    const ped = { x: 0, z: -3, vx: 0, vz: -1.3 }; // na severní polovině jde na sever
    const x = { x: 0, z: 0, ctrl: -1, waiting: 0, peds: [ped] };
    expect(crossingBlocks(x, Math.PI / 2, lat, 1.6, true)).toBe(false); // na východ: pravý pruh na jihu, chodec odchází
    expect(crossingBlocks(x, -Math.PI / 2, lat, 1.6, true)).toBe(true); // na západ: pravý pruh na severu, chodec v něm
  });

  it('dva různě rychlí chodci: přechod blokuje, dokud pruh nepřejde i pomalejší', () => {
    const fast = { x: 0, z: 6, vx: 0, vz: -1.6 }, slow = { x: 0, z: 6, vx: 0, vz: -0.9 };
    const x = { x: 0, z: 0, ctrl: -1, waiting: 0, peds: [fast, slow] };
    let t = 0, freeAt = -1, fastGone = -1;
    for (; t < 20; t += 0.1) {
      for (const p of x.peds) p.z += p.vz * 0.1;
      if (fastGone < 0 && !crossingBlocks({ ...x, peds: [fast] }, Math.PI / 2, lat, 1.6, false)) fastGone = t;
      if (!crossingBlocks(x, Math.PI / 2, lat, 1.6, false)) { freeAt = t; break; }
    }
    expect(fastGone).toBeGreaterThan(0);
    expect(freeAt).toBeGreaterThan(fastGone + 2);
  });

  it('čekající chodec u nesemaforového přechodu zastaví jen auto, které pohodlně zastaví', () => {
    const x = { x: 0, z: 0, ctrl: -1, waiting: 1, peds: [] };
    expect(crossingBlocks(x, Math.PI / 2, lat, 1.6, true)).toBe(true);
    expect(crossingBlocks(x, Math.PI / 2, lat, 1.6, false)).toBe(false);
    expect(crossingBlocks({ ...x, ctrl: 4 }, Math.PI / 2, lat, 1.6, true)).toBe(false); // na semaforu řídí světla
  });

  it('odbočující auto vidí přechod na začátku příští hrany (i na zelenou) a zastaví před ním', () => {
    const c = { name: 'x' };
    const out: XAhead<typeof c>[] = [];
    // vlastní hrana 30 m, auto 5 m před koncem; přechod 6 m za uzlem na příští hraně (projeté proti směru a → b)
    const n = scanCrossings(undefined, 30, true, 25, 4.4, { refs: [{ c, s: 34, h: 0 }], len: 40, forward: false }, CROSS_ZONE, out);
    expect(n).toBe(1);
    expect(out[0].next).toBe(true);
    expect(out[0].dist).toBeCloseTo(30 - 25 - 2.2 + 6 - CROSS_ZONE);
    expect(out[0].h).toBeCloseTo(Math.PI); // proti směru hrany
    // přechod daleko na příští hraně se nehlídá; projetý přechod na vlastní hraně také ne
    expect(scanCrossings(undefined, 30, true, 25, 4.4, { refs: [{ c, s: 0, h: 0 }], len: 40, forward: false }, CROSS_ZONE, out)).toBe(0);
    expect(scanCrossings([{ c, s: 5, h: 0 }], 30, true, 25, 4.4, null, CROSS_ZONE, out)).toBe(0);
  });

  it('auto čeká před obsazeným přechodem i přes 20 s (žádný strop) a po odchodu chodce se rozjede', () => {
    const c = { x: 0, z: 0, ctrl: -1, waiting: 0, peds: [] as { x: number; z: number; vx: number; vz: number }[] };
    const refs = [{ c, s: 80, h: Math.PI / 2 }];
    const out: XAhead<typeof c>[] = [];
    const ped = { x: 80, z: lat, vx: 0, vz: 0 }; // stojí v pruhu auta (např. pomalý chodec)
    let s = 0, v = 12, wait = 0, maxWait = 0, moved = -1;
    for (let t = 0; t < 60; t += 0.05) {
      c.peds = t < 40 ? [ped] : [];
      c.x = 80;
      const n = scanCrossings(refs, 200, true, s, 4.4, null, CROSS_ZONE, out);
      let gap = Infinity;
      for (let i = 0; i < n; i++) if (out[i].dist >= -0.3 && crossingBlocks(c, out[i].h, lat, 1.6, false)) gap = Math.min(gap, out[i].dist - 1);
      v = Math.max(0, v + clampAccel(idmAccel(v, 13, gap, v)) * 0.05);
      if (gap < 0.3) v = 0;
      s += v * 0.05;
      wait = v < 0.3 ? wait + 0.05 : 0;
      maxWait = Math.max(maxWait, wait);
      if (t > 40 && moved < 0 && s + 2.2 > 80 + CROSS_ZONE) moved = t;
      if (t < 40) expect(s + 2.2).toBeLessThan(80 - CROSS_ZONE);
    }
    expect(maxWait).toBeGreaterThan(20);
    expect(moved).toBeGreaterThan(40);
    expect(moved).toBeLessThan(50);
  });
});

describe('chodníky a přechody', () => {
  it('chodník se na vozovce přeruší, krátké zbytky zmizí', () => {
    const pts = [0, 0, 100, 0];
    const cum = [0, 100];
    const round = (r: number[][]) => r.map((a) => a.map((v) => Math.round(v * 1000) / 1000));
    expect(round(cutPolyline(pts, cum, [[45, 55], [-3, 4]]))).toEqual([[4, 0, 45, 0], [55, 0, 100, 0]]);
    expect(cutPolyline(pts, cum, [[5, 95]])).toEqual([]);
    expect(round(cutPolyline([0, 0, 50, 0, 50, 50], [0, 50, 100], [[40, 60]]))).toEqual([[0, 0, 40, 0], [50, 10, 50, 50]]);
  });

  it('konec přechodu se napojí i doprostřed dlouhé trasy (průmět na úsek)', () => {
    const pr = projectOnPolyline([0, 0, 200, 0, 200, 100], [0, 200, 300], 120, 3);
    expect(pr.s).toBeCloseTo(120);
    expect(pr.d).toBeCloseTo(3);
    const pr2 = projectOnPolyline([0, 0, 200, 0, 200, 100], [0, 200, 300], 197, 50);
    expect(pr2.s).toBeCloseTo(250);
  });

  it('v oblouku přidá tětivy rovného vozu, na přímé trati ne', () => {
    expect(curveChords([0, 0, 200, 0], 31)).toEqual([]);
    // čtvrtkruh o poloměru 25 m: tětiva 31 m se odchýlí o ~5 m
    const arc: number[] = [];
    for (let a = 0; a <= 90; a += 5) arc.push(25 * Math.sin((a * Math.PI) / 180), 25 - 25 * Math.cos((a * Math.PI) / 180));
    const ch = curveChords([-50, 0, ...arc, 25, 75], 31);
    expect(ch.length).toBeGreaterThan(8);
    expect(ch.length % 4).toBe(0);
  });
});

describe('GridIndex.removeWhere (vyřazení cest přechodů ze zdrojů chodců)', () => {
  it('odebere položky ze všech dlaždic a buněk, ostatní zůstanou', async () => {
    const { GridIndex } = await import('../../src/city/spatial');
    const gi = new GridIndex<{ id: number }>(10);
    const a = { id: 1 }, b = { id: 2 }, c = { id: 3 };
    gi.add('0,0', a, 0, 0, 25, 5); gi.add('0,0', b, 2, 2); gi.add('1,0', c, 3, 3);
    expect(gi.removeWhere((x) => x.id !== 2)).toEqual(expect.arrayContaining([a, c]));
    expect(gi.query(5, 5, 30)).toEqual([b]);
    expect(gi.removeChunk('1,0')).toEqual([]);
    expect(gi.removeChunk('0,0')).toEqual([b]);
  });
});
