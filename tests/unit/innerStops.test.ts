// Stopčáry uvnitř světelné křižovatky (#219): křížení dvojité vozovky a přechod na krátkém výjezdu je nemají.
import { describe, it, expect } from 'vitest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, NODE, WAY, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { nodeStats, prepareSignals, signalStops } from '../../src/roads/signals';
import { innerLanes, signalJunctions } from '../../src/roads/innerStops';
import { newBoxPath, boxPathPush, pathHit } from '../../src/roads/trafficLogic';

const cls = ROAD_CLASSES.indexOf('secondary'), TWO = EDGE.CAR_F | EDGE.CAR_B, SF = EDGE.CAR_F | EDGE.SIG_B;

/**
 * Příčná ulice 0 → 1 → 2 → 3 přes dvojitou vozovku: na sever jede 4 → 1 → 5, na jih 6 → 2 → 7; `gap` = vzdálenost
 * vozovek. Semafor mají všechny vjezdy (s `signals`) a spojka 1 → 2 mezi vozovkami.
 */
function dual(gap: number, signals = true): RoadGraphInput {
  const s = signals ? EDGE.SIG_B : 0;
  return {
    names: [''], ways: [{ id: 1, cls, lanes: 1, speed: 50, w: 7, flags: WAY.AI, surf: 0, name: 0 }],
    nodes: [[-100, 0], [0, 0], [gap, 0], [gap + 100, 0], [0, 100], [0, -100], [gap, -100], [gap, 100]].map(([x, z]) => ({ x, z, flags: 0 })),
    edges: [
      { a: 0, b: 1, way: 0, flags: SF, shape: [] }, { a: 1, b: 2, way: 0, flags: SF, shape: [] }, { a: 2, b: 3, way: 0, flags: EDGE.CAR_F, shape: [] },
      { a: 4, b: 1, way: 0, flags: EDGE.CAR_F | s, shape: [] }, { a: 1, b: 5, way: 0, flags: EDGE.CAR_F, shape: [] },
      { a: 6, b: 2, way: 0, flags: SF, shape: [] }, { a: 2, b: 7, way: 0, flags: EDGE.CAR_F, shape: [] },
    ].sort((p, q) => p.a - q.a),
  };
}

const stopsOf = (input: RoadGraphInput) => {
  const d = decodeRoads(encodeRoads(input)), { carDegree, nodeWidth } = nodeStats(d);
  return { d, inner: innerLanes(d, carDegree, nodeWidth), stops: signalStops(d, carDegree, nodeWidth) };
};
const from = (d: ReturnType<typeof stopsOf>['d'], stops: { edge: number }[]) => stops.map((s) => d.edges.a[s.edge]).sort();

describe('vnitřní stopčáry', () => {
  it('mezi blízkými vozovkami není, vnější vjezdy zůstanou', () => {
    const { d, inner, stops } = stopsOf(dual(12));
    expect(from(d, stops)).toEqual([0, 4, 6]);
    expect(inner.size).toBe(1);
    expect([...inner].map((k) => [d.edges.a[k >> 1], d.edges.b[k >> 1], k & 1])).toEqual([[1, 2, 1]]);
  });

  it('kde se vůz mezi vozovky vejde, stopčára zůstane', () => {
    const { d, stops } = stopsOf(dual(30));
    expect(from(d, stops)).toEqual([0, 1, 4, 6]);
  });

  it('když první křížení nemá semafor na všech vjezdech, stopčára zůstane', () => {
    const { d, stops } = stopsOf(dual(12, false));
    expect(from(d, stops)).toEqual([0, 1, 6]);
  });

  it('semafor přechodu těsně za křižovatkou auta na výjezdu nezastaví, dál od ní ano', () => {
    const cross = (exit: number): RoadGraphInput => ({
      names: [''], ways: [{ id: 1, cls, lanes: 2, speed: 50, w: 8, flags: WAY.AI, surf: 0, name: 0 }],
      nodes: [[0, 0], [-100, 0], [100, 0], [0, 100], [0, -exit], [0, -200]].map(([x, z]) => ({ x, z, flags: 0 })),
      edges: [...[1, 2, 3].map((a) => ({ a, b: 0, way: 0, flags: TWO | EDGE.SIG_B, shape: [] })),
        { a: 0, b: 4, way: 0, flags: TWO | EDGE.SIG_A | EDGE.SIG_B, shape: [] }, { a: 4, b: 5, way: 0, flags: TWO, shape: [] }].sort((p, q) => p.a - q.a),
    });
    const near = stopsOf(cross(9)), far = stopsOf(cross(40));
    const exits = ({ d, stops }: typeof near) => stops.filter((s) => s.node === [...d.nodes.z].findIndex((z) => z < -1 && z > -100)).length;
    expect(exits(near)).toBe(0);
    expect(exits(far)).toBe(1);
    // Od okraje křižovatky by místo vyšlo, ale stopčára je 3 m před zebrou (Stárkova × Klimentská).
    const zebra = cross(14);
    zebra.nodes[4].flags = NODE.CROSSING;
    expect(exits(stopsOf(cross(14)))).toBe(1);
    expect(exits(stopsOf(zebra))).toBe(0);
    const prep = prepareSignals(decodeRoads(encodeRoads(zebra)));
    expect(prep.innerStops.some(s => s.node === 4)).toBe(true);
    zebra.edges.find(e => e.a === 0 && e.b === 4)!.flags &= ~EDGE.SIG_A;
    expect(exits(stopsOf(zebra))).toBe(1);
  });

  it('příprava semaforů předá směry uvnitř křižovatky dopravě', () => {
    const d = decodeRoads(encodeRoads(dual(12)));
    expect(prepareSignals(d).inner.size).toBe(1);
  });

  it('nezacyklí se na smyčce hran nulové délky stupně 2', () => {
    const input: RoadGraphInput = {
      names: [''], ways: [{ id: 1, cls, lanes: 1, speed: 50, w: 7, flags: WAY.AI, surf: 0, name: 0 }],
      nodes: [{ x: 0, z: 0, flags: 0 }, { x: 0, z: 0, flags: 0 }, { x: 0, z: 0, flags: 0 }],
      edges: [
        { a: 0, b: 1, way: 0, flags: TWO | EDGE.SIG_B, shape: [] },
        { a: 1, b: 2, way: 0, flags: TWO, shape: [] },
        { a: 2, b: 0, way: 0, flags: TWO, shape: [] },
      ],
    };
    const d = decodeRoads(encodeRoads(input)), { carDegree, nodeWidth } = nodeStats(d);
    expect(() => innerLanes(d, carDegree, nodeWidth)).not.toThrow();
    const g = { d, adjStart: new Uint32Array([0, 2, 4, 6]), adjEdge: new Uint32Array([0, 2, 0, 1, 1, 2]) };
    expect(() => signalJunctions(g, carDegree, [{ edge: 0, node: 1 }])).not.toThrow();
  });
});

describe('karoserie v dráze (pathHit)', () => {
  const line = (x0: number, z0: number, dx: number, dz: number) => {
    const p = newBoxPath(); p.r = 0.9;
    for (let u = -10; u <= 10; u++) boxPathPush(p, x0 + dx * u, z0 + dz * u, u);
    return p;
  };
  it('vrátí první místo dráhy, kde stojící vůz překáží', () => {
    const a = line(0, 0, 1, 0), b = line(4, 0, 0, 1);
    expect(pathHit(a, -10, b, -2, 2, 0.1)).toBe(3);
    expect(pathHit(a, -10, b, 5, 9, 0.1)).toBe(Infinity); // vůz už vyklidil
    expect(pathHit(a, 6, b, -2, 2, 0.1)).toBe(Infinity); // za ním
  });
});
