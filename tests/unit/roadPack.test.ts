import { preparedTest } from '../lib/preparedTest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { decodeRoads, encodeRoads, EDGE, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { packRoads, ROAD_PACKED_VERSION, unpackRoads, unpackRoadsSync } from '../../src/data/roadPack.mjs';
// @ts-expect-error větev pro Node bez deklarací, typy dává `Zlib`
import * as zlib from '../../src/data/terrainZlib.mjs';
import route from '../../src/data/marathonRoute.json';

type Zlib = Record<'deflateSync' | 'inflateSync', (data: Uint8Array) => Uint8Array>;
const { deflateSync, inflateSync }: Zlib = zlib;

// Komprese trvá dvě třetiny balení. Pro stejné bajty se může spočítat předem, jiné se komprimují jako vždy.
const ready = vi.hoisted((): { body: Uint8Array; packed: Uint8Array }[] => []);
vi.mock('../../src/data/terrainZlib.mjs', async (original) => {
  const real = await original<Zlib>();
  return { ...real, deflateSync: (data: Uint8Array) => ready.find(({ body }) => Buffer.compare(body, data) === 0)?.packed ?? real.deflateSync(data) };
});

const published = readFileSync('public/data/roads.bin');
const versionOf = (b: Uint8Array) => b[4] | (b[5] << 8);
const modeOf = (b: Uint8Array) => b[6] | (b[7] << 8);

const way = (id: number, limit?: number) =>
  ({ id, cls: 11, lanes: 2, speed: 30, ...(limit === undefined ? {} : { limit }), w: 6.5, flags: 0, surf: 0, name: id % 2 ? 0 : -1 });
const edge = (a: number, b: number, w: number, shape: number[] = [], flags = EDGE.CAR_F) => ({ a, b, way: w, flags, shape });
/** Řetěz po cestě proti směru číslování, odbočka, smyčka a dvě souběžné hrany téže cesty. */
const graph = (limit?: number): RoadGraphInput => ({
  names: ['Příčná'],
  ways: [way(7, limit), way(5_000_000_001, limit), way(5_000_000_002, limit)],
  nodes: [[0, 0], [50, 0], [100, -20.5], [100, 40], [-300.2, 7]].map(([x, z], i) => ({ x, z, flags: i })),
  edges: [
    edge(0, 1, 0), edge(0, 1, 1, [10, 5, 20, 5]), edge(0, 1, 1, [10, -5]), edge(1, 2, 0, [60, 0]),
    edge(2, 2, 2, [110, -20, 110, -30]), edge(3, 2, 1), edge(4, 0, 0, [], EDGE.FOOT),
  ],
});
/** Tunel přidá za hrany tabulku profilů (formát v4), výšky jsou ve vedlejším souboru. */
const withTunnel = (): RoadGraphInput => {
  const g = graph(50);
  g.edges[0].tunnel = { tube: 3, s0: 0, s1: 50, y0: 1.2, y1: -4, g0: 0.01, g1: -0.08 };
  return g;
};
const empty: RoadGraphInput = { names: [], ways: [], nodes: [], edges: [] };

describe('obal roads.bin v5', () => {
  describe('vydaný graf', () => {
    let unpacked: Uint8Array;
    const raw = () => unpacked ??= unpackRoadsSync(published);

    it('je zabalený po cestách a má otisk trasy maratonu', () => {
      expect(versionOf(published)).toBe(ROAD_PACKED_VERSION);
      expect(modeOf(published)).toBe(1);
      expect(versionOf(raw())).toBe(4);
      expect(createHash('sha256').update(raw()).digest('hex')).toBe(route.graphSha256);
    });
    it('asynchronně se rozbalí na stejná data', async () => {
      expect(Buffer.compare(await unpackRoads(published), raw())).toBe(0);
    });
    preparedTest('zabalí se zpět stejně a pod polovinu původní velikosti', 3, function* () {
      raw();
      yield;
      const body = inflateSync(published.subarray(12)); // za hlavičkou obalu
      ready.push({ body, packed: deflateSync(body) });
      yield;
      const packed = packRoads(raw());
      yield;
      expect(Buffer.compare(packed, published)).toBe(0);
      expect(published.length).toBeLessThan(raw().length * 0.5);
    });
  });

  it.each([['v1', graph()], ['v3', graph(50)], ['v4 s tunelem', withTunnel()], ['prázdný', empty]])('malý graf %s projde beze ztráty', async (_, input) => {
    const raw = encodeRoads(input), packed = packRoads(raw);
    expect(modeOf(packed)).toBe(1);
    expect(unpackRoadsSync(packed)).toEqual(raw);
    expect(await unpackRoads(packed.slice().buffer)).toEqual(raw);
    expect(decodeRoads(packed, null)).toEqual(decodeRoads(raw, null));
  });

  it('graf s jiným pořadím hran uloží beze změny pořadí', () => {
    const input = graph(50);
    [input.edges[1], input.edges[3]] = [edge(0, 2, 0), edge(1, 2, 0)];
    const raw = encodeRoads(input), packed = packRoads(raw);
    expect(modeOf(packed)).toBe(0);
    expect(unpackRoadsSync(packed)).toEqual(raw);
  });

  it('nezabalený i už zabalený soubor nechá být', async () => {
    const raw = encodeRoads(graph(50)), packed = packRoads(raw);
    expect(packRoads(packed)).toBe(packed);
    expect(await unpackRoads(raw)).toBe(raw);
    expect(() => decodeRoads(new Uint8Array([1, 2, 3]))).toThrow('magic');
  });

  it('poškozený obal odmítne', async () => {
    const packed = packRoads(encodeRoads(graph(50)));
    const wrongLength = packed.slice(); wrongLength[8]++;
    const wrongMode = packed.slice(); wrongMode[6] = 9;
    expect(() => unpackRoadsSync(wrongLength)).toThrow('poškozený obal');
    expect(() => unpackRoadsSync(wrongMode)).toThrow('poškozený obal');
    await expect(unpackRoads(packed.subarray(0, packed.length - 6))).rejects.toThrow();
  });
});
