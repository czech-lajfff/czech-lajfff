import { describe, expect, it } from 'vitest';
import { shoreSpans } from '../../src/world/embankment';
import { quayAt, quayField, QUAY_RANGE } from '../../src/world/quayCut';
import { waterAtlas } from '../../src/world/waterDetail';
import { QUAY_DEPTH, riverDepth, DEPTH_MAX } from '../../src/world/ultra/water/riverDepth';

// řeka 200 × 60 m; horní břeh (z = 0) má zeď, ostatní ne
const river = [0, 0, 200, 0, 200, 60, 0, 60];
const spans = (inc: (x: number, z: number) => boolean) => [...shoreSpans(river, inc).values()].flat();
const wall = (_x: number, z: number) => z === 0;
const build = (crown = true) => quayField(spans(wall), spans((x, z) => !wall(x, z)), () => 2, () => crown)!;
const at = (f: ReturnType<typeof build>, x: number, z: number) => f.data[((z - f.z0) / f.cell * f.nx + (x - f.x0) / f.cell) * 2];

describe('řez terénu před nábřežní zdí', () => {
  it('vzdálenost od řezu je lineární a nula leží 3 m za lícem', () => {
    const f = build();
    expect([10, 0, -10, -20].map((z) => at(f, 100, z))).toEqual([-13, -3, 7, 17]);
    expect(f.data[((0 - f.z0) / f.cell * f.nx + (100 - f.x0) / f.cell) * 2 + 1]).toBe(2);
  });
  it('protější břeh beze zdi zůstane celý, hranice vede kousek za středem řeky', () => {
    const f = build();
    // o 6 m blíž k břehu beze zdi: v úzkém kanálu má zeď přednost
    expect(at(f, 100, 30)).toBeCloseTo(-6);
    expect(quayAt(f, 100, 33)).toBeCloseTo(0);
    expect(at(f, 100, 40)).toBeGreaterThan(0);
    expect(at(f, 100, 60)).toBeGreaterThan(0);
    expect(at(f, 100, 70)).toBeGreaterThan(0);
    expect(at(f, -60, -50)).toBe(QUAY_RANGE);
  });
  it('bez koruny (pod mostem) vede řez těsně u líce, bez zdí pole není', () => {
    expect(at(build(false), 100, -10)).toBeCloseTo(9.7);
    expect(quayField([], spans(() => true), () => 0, () => true)).toBeNull();
  });
  it('u zdi není mělká voda tam, kde se svah nekreslí; u břehu beze zdi zůstane', () => {
    const f = build(), nx = 60, nz = 25, labels = new Uint8Array(nx * nz), bbox = { minX: -20, minZ: -20, maxX: 220, maxZ: 80 };
    for (let j = 5; j < 20; j++) for (let i = 5; i < 55; i++) labels[j * nx + i] = 1;
    const mask = { labels, nx, nz, cell: 4, bbox, levels: new Float32Array([0, 2]) };
    const floorAt = () => 2, near = (x: number, z: number) => quayAt(f, x, z); // samá mělčina
    expect(near(100, 5)).toBeCloseTo(-8);
    const deep = riverDepth(mask, floorAt, near);
    const depth = (x: number, z: number) => deep.data[Math.floor((z - deep.z) / 4) * deep.width + Math.floor((x - deep.x) / 4)] / 255 * DEPTH_MAX;
    // i buňka na souši těsně za zdí, jinak by ji lineární filtr do vody přimíchal
    for (const z of [-2, 2, 10, 20]) expect(depth(100, z)).toBeCloseTo(QUAY_DEPTH, 1);
    expect(depth(100, 58)).toBe(0);
    const atlas = waterAtlas(mask, { floorAt, deckAt: () => null, quayAt: near });
    const shallow = (x: number, z: number) => atlas.data[(Math.floor((z - atlas.z) / 8) * atlas.width + Math.floor((x - atlas.x) / 8)) * 2];
    for (const z of [0, 10, 20]) expect(shallow(100, z)).toBe(0);
    expect(shallow(100, 58)).toBe(252);
  });
});
