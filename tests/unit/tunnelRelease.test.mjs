import { describe, expect, it } from 'vitest';
import { EDGE, WAY, decodeRoads, encodeRoads, roadLevels } from '../../src/data/roadCodec.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { ringBores } from '../../tools/lib/ringTunnels.mjs';
import { assertPreservesRoadGraph, assertRingTunnelRelease, mergeTunnelGraph } from '../../tools/lib/tunnelRelease.mjs';

function ringGraph({ changedSpeed = false, reverseTunnel = false } = {}) {
  const ids = ringBores.flat();
  const wayIds = [100, ...ids].sort((a, b) => a - b);
  const wayIndex = new Map(wayIds.map((id, index) => [id, index]));
  const edges = [], tunnels = new Map();
  for (const chain of ringBores) chain.forEach((id, segment) => {
    const edge = edges.length;
    edges.push({ a: edge * 2, b: edge * 2 + 1, way: wayIndex.get(id), flags: EDGE.CAR_F });
    tunnels.set(edge, { tube: chain[0], s0: segment, s1: segment + 1, y0: 10, y1: 9, g0: -0.01, g1: -0.01 });
  });
  if (reverseTunnel) edges[0].flags = EDGE.CAR_B;
  const ways = {
    id: Float64Array.from(wayIds), cls: new Uint8Array(wayIds.length), lanes: new Uint8Array(wayIds.length).fill(2),
    speed: new Uint8Array(wayIds.length).fill(70), limit: new Uint8Array(wayIds.length).fill(70),
    w: new Float32Array(wayIds.length).fill(10), flags: new Uint8Array(wayIds.length).fill(WAY.AI),
    surf: new Uint8Array(wayIds.length), name: new Int32Array(wayIds.length).fill(-1),
  };
  if (changedSpeed) ways.limit[wayIndex.get(ids[0])] = 50;
  return {
    names: [], ways,
    nodes: { x: Float32Array.from({ length: edges.length * 2 }, (_, index) => index), z: new Float32Array(edges.length * 2), flags: new Uint8Array(edges.length * 2) },
    edges: {
      a: Uint32Array.from(edges, (edge) => edge.a), b: Uint32Array.from(edges, (edge) => edge.b),
      way: Uint32Array.from(edges, (edge) => edge.way), flags: Uint8Array.from(edges, (edge) => edge.flags),
      shapeStart: new Uint32Array(edges.length + 1), len: new Float32Array(edges.length),
    },
    shape: new Float32Array(), tunnels,
  };
}

function releasedBase() {
  const names = ['Ulice A', 'Ulice B', 'Ulice C', 'Ulice D', 'Letenský tunel'];
  const ways = [
    { id: 100, cls: 11, lanes: 2, speed: 50, limit: 50, w: 6.5, flags: WAY.AI, surf: 0, name: 0 },
    { id: 200, cls: 11, lanes: 2, speed: 50, limit: 50, w: 6.5, flags: WAY.AI, surf: 0, name: 1 },
    { id: 300, cls: 11, lanes: 2, speed: 50, limit: 50, w: 6.5, flags: WAY.AI, surf: 0, name: 2 },
    { id: 400, cls: 11, lanes: 2, speed: 50, limit: 50, w: 6.5, flags: WAY.AI, surf: 0, name: 3 },
    { id: 28273612, cls: 6, lanes: 2, speed: 50, limit: 50, w: 8, flags: WAY.AI, surf: 0, name: 4 },
  ];
  const nodes = [
    { x: 0, z: 0, flags: 0 }, { x: 10, z: 0, flags: 0 },
    { x: 30, z: 0, flags: 0 }, { x: 20, z: 0, flags: 0 },
    { x: 0, z: 10, flags: 0 }, { x: 10, z: 10, flags: 0 },
    { x: 30, z: 10, flags: 0 }, { x: 20, z: 10, flags: 0 },
    { x: 0, z: 20, flags: 0 }, { x: 10, z: 20, flags: 0 },
  ];
  const edges = [
    { a: 0, b: 1, way: 0, flags: EDGE.CAR_F, shape: [] },
    { a: 2, b: 3, way: 1, flags: EDGE.CAR_B, shape: [] },
    { a: 4, b: 5, way: 2, flags: EDGE.CAR_F, shape: [] },
    { a: 6, b: 7, way: 3, flags: EDGE.CAR_B, shape: [] },
    { a: 8, b: 9, way: 4, flags: EDGE.CAR_F | EDGE.CAR_B, shape: [],
      tunnel: { tube: 28273612, s0: 0, s1: 10, y0: 8, y1: 7, g0: -0.1, g1: -0.1 } },
  ];
  return { names, ways, nodes, edges };
}

function fragment(tube, surfaceA, surfaceB, z) {
  const surfaceNameA = `Ulice ${String.fromCharCode(65 + (surfaceA - 100) / 100)}`;
  const surfaceNameB = `Ulice ${String.fromCharCode(65 + (surfaceB - 100) / 100)}`;
  const names = [`Tunel ${tube}`, surfaceNameA, surfaceNameB];
  const ways = [
    { id: tube, cls: 2, lanes: 2, speed: 70, limit: 70, w: 14, flags: WAY.AI, surf: 0, name: 0 },
    { id: surfaceA, cls: 11, lanes: 2, speed: 50, limit: 50, w: 6.5, flags: WAY.AI, surf: 0, name: 1 },
    { id: surfaceB, cls: 11, lanes: 2, speed: 50, limit: 50, w: 6.5, flags: WAY.AI, surf: 0, name: 2 },
  ].sort((a, b) => a.id - b.id);
  const wayIndex = new Map(ways.map((way, index) => [way.id, index]));
  const nodes = [
    { x: 10, z, flags: 0 }, { x: 15, z, flags: 0 }, { x: 20, z, flags: 0 },
    { x: 0, z, flags: 0 }, { x: 30, z, flags: 0 },
  ];
  const edges = [
    { a: 0, b: 1, way: wayIndex.get(tube), flags: EDGE.CAR_F, shape: [], tunnel: { tube, s0: 0, s1: 5, y0: 0, y1: -0.5, g0: -0.1, g1: -0.1 } },
    { a: 1, b: 2, way: wayIndex.get(tube), flags: EDGE.CAR_F, shape: [], tunnel: { tube, s0: 5, s1: 10, y0: -0.5, y1: -1, g0: -0.1, g1: -0.1 } },
    { a: 3, b: 0, way: wayIndex.get(surfaceA), flags: EDGE.CAR_F, shape: [] },
    { a: 4, b: 2, way: wayIndex.get(surfaceB), flags: EDGE.CAR_B, shape: [] },
  ];
  return { names, ways, nodes, edges };
}

/** graf po zápisu a načtení (výšky tunelů jdou zvlášť jako v roads-levels.json) */
function written(graph) { return decodeRoads(encodeRoads(graph), roadLevels(graph)); }

describe('vydání silničních tunelů do trvalého grafu', () => {
  it('přijímá čtyři ověřené jednosměrné trouby a rychlostní limity', () => {
    expect(() => assertRingTunnelRelease(ringGraph())).not.toThrow();
  });

  it('odmítá změněný směr nebo rychlostní limit tunelové hrany', () => {
    expect(() => assertRingTunnelRelease(ringGraph({ reverseTunnel: true }))).toThrow(/jednosměrný automobilový přístup/);
    expect(() => assertRingTunnelRelease(ringGraph({ changedSpeed: true }))).toThrow(/rychlost/);
  });

  it('při vydání v obou pořadích zachová indexy hran z mainu včetně Letenského tunelu', () => {
    const base = written(releasedBase());
    const a = written(fragment(15, 100, 200, 0));
    const b = written(fragment(20, 300, 400, 10));
    const merge = (graph, part) => written(mergeTunnelGraph(graph, part));
    const ab = merge(merge(base, a), b), ba = merge(merge(base, b), a);

    expect(() => assertPreservesRoadGraph(base, ab)).not.toThrow();
    expect(() => assertPreservesRoadGraph(base, ba)).not.toThrow();
    expect(ab.edges.a.length).toBe(base.edges.a.length + 8);
    expect(ba.edges.a.length).toBe(base.edges.a.length + 8);
    expect(ab.tunnels?.get(4)?.tube).toBe(28273612);
    expect(ba.tunnels?.get(4)?.tube).toBe(28273612);
    expect(new Set([...ab.tunnels.values()].map((span) => span.tube))).toEqual(new Set([15, 20, 28273612]));
    expect(new Set([...ba.tunnels.values()].map((span) => span.tube))).toEqual(new Set([15, 20, 28273612]));
    expect([...ab.edges.a].slice(0, base.edges.a.length)).toEqual([...base.edges.a]);
    expect([...ba.edges.a].slice(0, base.edges.a.length)).toEqual([...base.edges.a]);
  });

  it('odmítá změnu atributu původní cesty', () => {
    const base = written(releasedBase());
    const changed = written(releasedBase());
    changed.ways.speed[0] = 40;
    expect(() => assertPreservesRoadGraph(base, changed)).toThrow(/speed/);
  });
});

it('vydaný graf obsahuje obousměrnou Letnou a čtyři jednosměrné trouby okruhu (#205)', () => {
  const { tunnels, edges, ways } = readRoads();
  const tubes = new Map();
  for (const [e, span] of tunnels) {
    const chain = tubes.get(span.tube) ?? [];
    chain.push([span.s0, ways.id[edges.way[e]]]);
    tubes.set(span.tube, chain);
    expect(edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)).toBe(span.tube === 28273612 ? EDGE.CAR_F | EDGE.CAR_B : EDGE.CAR_F);
  }
  expect(tubes.size).toBe(5);
  for (const chain of [[28273612], ...ringBores]) {
    // Jednu cestu OSM může graf dělit na více navazujících hran.
    const ids = tubes.get(chain[0]).sort((a, b) => a[0] - b[0]).map(([, id]) => id);
    expect(ids.filter((id, i) => id !== ids[i - 1])).toEqual(chain);
  }
});
