// Výšky tunelů (DMR 5G) mimo silniční graf z OSM: spojení dá původní vydaný graf, chybějící nebo cizí výšky se odmítnou.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeRoads, encodeRoads, roadLevels, type RoadLevels } from '../../src/data/roadCodec.mjs';
import { unpackRoadsSync } from '../../src/data/roadPack.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const bytes = unpackRoadsSync(readFileSync('public/data/roads.bin')); // otisk platí pro rozbalený graf, hlídá tak i bezztrátový obal
const levels = JSON.parse(readFileSync('public/data/roads-levels.json', 'utf8')) as RoadLevels;

it('starý formát v3 s výškami uvnitř se čte dál', () => {
  const tunnel = { tube: 7, s0: 0, s1: 10, y0: 5.3, y1: -4.8, g0: -0.05, g1: 0.021 };
  const graph = {
    names: [], ways: [{ id: 7, cls: 4, lanes: 2, speed: 50, limit: 50, w: 7, flags: 0, surf: 0, name: -1 }],
    nodes: [{ x: 0, z: 0, flags: 0 }, { x: 10, z: 0, flags: 0 }], edges: [{ a: 0, b: 1, way: 0, flags: 3, shape: [], tunnel }],
  };
  // jediný profil je na konci souboru: … s0 s1 [y0 y1] g0 g1; výšky v dm jako zigzag varint, sklony tu po 1 bajtu
  const varint = (v: number) => { const u = v < 0 ? -2 * v - 1 : 2 * v; return u < 128 ? [u] : [(u & 127) | 128, u >> 7]; };
  const split = encodeRoads(graph), end = split.length - 2;
  const old = Buffer.concat([split.subarray(0, end), Buffer.from([tunnel.y0, tunnel.y1].flatMap((y) => varint(Math.round(y * 10)))), split.subarray(end)]);
  old[4] = 3;
  expect(decodeRoads(old)).toEqual(decodeRoads(split, roadLevels(graph)));
});

it('výšky odpovídají grafu a zpětný převod je shodný', () => {
  expect(JSON.stringify(roadLevels(readRoads()))).toBe(JSON.stringify(levels));
});

it('graf s tunelem bez výšek nebo s cizími výškami odmítne, null vrátí graf bez profilů', () => {
  expect(() => decodeRoads(bytes)).toThrow('chybí výšky');
  expect(() => decodeRoads(bytes, { tunnels: [] })).toThrow('neodpovídají');
  expect(() => decodeRoads(bytes, { tunnels: [{ ...levels.tunnels[0], tube: 1 }] })).toThrow('neodpovídají');
  const flat = decodeRoads(bytes, null);
  expect(flat.tunnels).toBeUndefined();
  expect(flat.edges.a.length).toBe(readRoads().edges.a.length);
});

it('více profilů jedné trouby projde kodekem beze změny', () => {
  const tunnel = (s0: number, s1: number, y0: number, y1: number) => ({ tube: 7, s0, s1, y0, y1, g0: -0.05, g1: 0.021 });
  const way = { id: 7, cls: 4, lanes: 2, speed: 50, limit: 50, w: 7, flags: 0, surf: 0, name: -1 };
  const graph = {
    names: [], ways: [way], nodes: [{ x: 0, z: 0, flags: 0 }, { x: 10, z: 0, flags: 0 }, { x: 30, z: 0, flags: 0 }],
    edges: [{ a: 0, b: 1, way: 0, flags: 3, shape: [], tunnel: tunnel(0, 10.4, 5.3, -4.8) }, { a: 1, b: 2, way: 0, flags: 3, shape: [], tunnel: tunnel(10.4, 30.7, -4.8, 0) }],
  };
  const d = decodeRoads(encodeRoads(graph), roadLevels(graph));
  expect([...d.tunnels!.values()]).toEqual(graph.edges.map((e) => e.tunnel));
});
