// Průjezdná síť dopravní AI (#219): jednosměrka bez pokračování a kus ulice bez cesty zpět se neberou.
import { describe, it, expect } from 'vitest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { liveLanes, ringCapacity, trafficRings } from '../../src/roads/trafficNetwork';

const TWO = EDGE.CAR_F | EDGE.CAR_B;

/** mřížka n × n obousměrných ulic a z jejího uzlu 0 tři odbočky: past, obyčejná slepá ulice a kus za jednosměrkou */
function town(n: number) {
  const nodes = [], edges: { a: number; b: number; way: number; flags: number; shape: number[] }[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    nodes.push({ x: 100 * i, z: 100 * j, flags: 0 });
    const a = j * n + i;
    if (i < n - 1) edges.push({ a, b: a + 1, way: 0, flags: TWO, shape: [] });
    if (j < n - 1) edges.push({ a, b: a + n, way: 0, flags: TWO, shape: [] });
  }
  const k = n * n;
  for (let i = 1; i <= 5; i++) nodes.push({ x: -50 * i, z: -20 * i, flags: 0 });
  edges.push(
    { a: 0, b: k, way: 0, flags: EDGE.CAR_F, shape: [] }, { a: k, b: k + 1, way: 1, flags: EDGE.CAR_F, shape: [] }, // ústí do ulice bez provozu
    { a: 0, b: k + 2, way: 0, flags: TWO, shape: [] }, // slepá ulice
    { a: 0, b: k + 3, way: 0, flags: EDGE.CAR_F, shape: [] }, { a: k + 3, b: k + 4, way: 0, flags: TWO, shape: [] }, // bez cesty zpět
  );
  edges.sort((p, q) => p.a - q.a);
  const way = (id: number, flags: number) => ({ id, cls: ROAD_CLASSES.indexOf('residential'), lanes: 2, speed: 30, w: 6, flags, surf: 0, name: 0 });
  const d = decodeRoads(encodeRoads({ names: [''], ways: [way(1, WAY.AI), way(2, 0)], nodes, edges })), live = liveLanes(d);
  const lane = (a: number, b: number) => {
    for (let e = 0; e < d.edges.a.length; e++) {
      if (d.edges.a[e] === a && d.edges.b[e] === b) return live[e * 2 + 1];
      if (d.edges.a[e] === b && d.edges.b[e] === a) return live[e * 2];
    }
    throw new Error(`hrana ${a}–${b} chybí`);
  };
  return { lane, k };
}

describe('průjezdná síť', () => {
  it('vynechá směry, odkud se do města nedá vrátit', () => {
    const { lane, k } = town(10);
    expect([lane(0, 1), lane(1, 0), lane(55, 56)]).toEqual([1, 1, 1]);
    expect(lane(0, k)).toBe(0);
    expect([lane(0, k + 2), lane(k + 2, 0)]).toEqual([1, 1]);
    expect([lane(0, k + 3), lane(k + 3, k + 4), lane(k + 4, k + 3)]).toEqual([0, 0, 0]);
  });
  it('malý zkušební graf neomezuje', () => {
    const { lane, k } = town(3);
    expect([lane(0, k), lane(0, k + 3)]).toEqual([1, 1]);
  });
});

describe('krátké okruhy jednosměrek', () => {
  it('najde okruh kolem bloku, velký okruh a obousměrné ulice ne', () => {
    const ring = (size: number) => {
      const nodes = [[0, 0], [size, 0], [size, size], [0, size], [-100, 0]].map(([x, z]) => ({ x, z, flags: 0 }));
      const edges = [[0, 1], [1, 2], [2, 3], [3, 0]].map(([a, b]) => ({ a, b, way: 0, flags: EDGE.CAR_F as number, shape: [] as number[] }));
      edges.push({ a: 4, b: 0, way: 0, flags: TWO, shape: [] });
      const way = { id: 1, cls: ROAD_CLASSES.indexOf('residential'), lanes: 1, speed: 30, w: 6, flags: WAY.AI, surf: 0, name: 0 };
      return trafficRings(decodeRoads(encodeRoads({ names: [''], ways: [way], nodes, edges: edges.sort((p, q) => p.a - q.a) })));
    };
    const small = ring(20);
    expect([...small.of]).toEqual([0, 0, 0, 0, -1]);
    expect(small.len[0]).toBeCloseTo(80, 0);
    expect(ring(60).len.length).toBe(0);
  });
  it('najde i okruh kratší než 50 m kolem malého bloku', () => {
    const nodes = [[0, 0], [7, 0], [7, 7], [0, 7], [-100, 0]].map(([x, z]) => ({ x, z, flags: 0 }));
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0]].map(([a, b]) => ({ a, b, way: 0, flags: EDGE.CAR_F as number, shape: [] as number[] }));
    edges.push({ a: 4, b: 0, way: 0, flags: TWO, shape: [] });
    const way = { id: 1, cls: ROAD_CLASSES.indexOf('residential'), lanes: 1, speed: 30, w: 6, flags: WAY.AI, surf: 0, name: 0 };
    const found = trafficRings(decodeRoads(encodeRoads({ names: [''], ways: [way], nodes, edges: edges.sort((p, q) => p.a - q.a) })));
    expect(found.len.length).toBe(1);
    expect(found.len[0]).toBeCloseTo(28, 0);
    expect([...found.of]).toEqual([0, 0, 0, 0, -1]);
  });
  it('na okruhu kratším než 50 m nechá aspoň jedno auto, delší kapacitu nemění', () => {
    expect(ringCapacity(28.5)).toBe(1);
    expect(ringCapacity(50)).toBe(2);
    expect(ringCapacity(80)).toBe(4);
    expect(ringCapacity(130)).toBe(8);
  });
});
