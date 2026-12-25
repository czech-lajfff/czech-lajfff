import { describe, expect, it } from 'vitest';
import { decodeRoads, EDGE, encodeRoads, ROAD_CLASSES, type RoadGraphInput } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { cornerWalls, pastPortal, placeStreetPlaques, plaqueHitsAddress, plaqueHitsShop, plaquesOverlap, streetJunctions, streetNameLines } from '../../src/roads/streetNameLayout';

const rect = (x: number, z: number) => [x, z, x + 10, z, x + 10, z + 10, x, z + 10];
const w = 5;
const east = { name: 'Křižíkova', dx: 1, dz: 0, width: w, length: 16, pointAt: (s: number) => ({ x: s, z: 0 }) };
const north = { ...east, name: 'Thámova', dx: 0, dz: -1, pointAt: (s: number) => ({ x: 0, z: -s }) };
const west = { ...east, dx: -1, pointAt: (s: number) => ({ x: -s, z: 0 }) };
const j = { x: 0, z: 0, arms: [east, north] };

describe('uliční tabule', () => {
  it('najde křižovatku pojmenovaných ulic jen v jednom dílu, včetně pěší ulice a záporné souřadnice', () => {
    const way = (id: number, cls: string, name: number) =>
      ({ id, cls: ROAD_CLASSES.indexOf(cls), name, w, lanes: 1, speed: 20, flags: 0, surf: 0 });
    const data: RoadGraphInput = {
      names: ['Křižíkova', 'Thámova', 'Na vyhlídce', 'Nádvoří', 'A1'],
      ways: [way(101, 'residential', 0), way(102, 'pedestrian', 1), way(103, 'residential', 2),
        way(104, 'square', 3), way(105, 'service_minor', 4)],
      nodes: [[-16, 0], [0, 0], [-32, 0], [-16, -16], [-16, 16], [-20, 12], [-12, 12]].map(([x, z]) => ({ x, z, flags: 0 })),
      edges: [[0, 1, 0], [2, 0, 0], [3, 0, 1], [4, 0, 2], [5, 0, 3], [6, 0, 4]].map(([a, b, way]) =>
        ({ a, b, way, flags: EDGE.FOOT | (way === 2 ? EDGE.BRIDGE : 0), shape: [] })),
    };
    const g = new RoadGraph(decodeRoads(encodeRoads(data)));
    expect(streetJunctions(g, -16, -16, 16)).toEqual([]);
    expect(streetJunctions(g, -32, 0, 16)).toEqual([]);
    const [cross] = streetJunctions(g, -16, 0, 16);
    expect(cross.arms).toMatchObject([east, west, north].map(({ pointAt, ...a }) => ({ ...a, pointAt: expect.any(Function) })));
    expect(cross.arms.map((a) => a.pointAt(4))).toMatchObject([{ x: -12, z: 0 }, { x: -20, z: 0 }, { x: -16, z: -4 }]);
    expect(streetJunctions(g, -16, 0, 16, new Set([102]))).toEqual([]); // pojmenovaná pasáž není uliční rameno
  });

  it('připevní tabuli na nejbližší vhodnou hranu, normálou k pojmenované ulici i při opačném vinutí', () => {
    const ring = rect(4, -14);
    const reverse = ring.flatMap((_, i) => i % 2 ? [] : ring.slice(ring.length - i - 2, ring.length - i));
    for (const p of [ring, reverse]) {
      const walls = [...cornerWalls(rect(11, -16)), ...cornerWalls(p)];
      const [a, b] = placeStreetPlaques(j, walls);
      expect([a.name, a.x, a.z, a.nz, a.roadZ]).toEqual(['Křižíkova', 4.62, -4, 1, 0]);
      expect([b.name, b.x, b.z, b.nx, b.roadX]).toEqual(['Thámova', 4, -4.62, -1, 0]);
      expect(placeStreetPlaques(j, walls, (p) => p.x > 8).every((p) => p.x >= 11)).toBe(true);
    }
  });

  it('nevybere krátkou hranu, podloubí, dvorní stranu ani falešný roh z rovné stěny', () => {
    expect(cornerWalls([0, 0, 0.3, 0, 0.3, 0.4, 0, 0.4])).toEqual([]);
    expect(cornerWalls([0, 0, 5, 0, 10, 0, 10, 10, 0, 10]).some((p) => p.ax === 5 && p.az === 0)).toBe(false);
    const ring = rect(4, -14);
    expect(placeStreetPlaques(j, cornerWalls(ring, (edge) => edge === 2)).map((p) => p.name)).toEqual(['Thámova']);
    const inward = cornerWalls(ring).map((p) => ({ ...p, nx: -p.nx, nz: -p.nz }));
    expect(placeStreetPlaques(j, inward)).toEqual([]);
  });

  it('nevyrábí tabuli pro každou hranu, ale smí označit obě protilehlá ramena', () => {
    const walls = [...cornerWalls(rect(4, -14)), ...cornerWalls(rect(-14, 4))];
    const signs = placeStreetPlaques({ ...j, arms: [east, east, west, west, north, north] }, walls);
    expect(signs.filter((p) => p.name === east.name)).toHaveLength(2);
    expect(signs.filter((p) => p.name === north.name)).toHaveLength(1);
    const a = signs[0];
    expect(plaquesOverlap(a, { ...a, x: a.x + 2.5 })).toBe(true);
    expect(plaquesOverlap(a, { ...a, nx: -a.nx, nz: -a.nz })).toBe(false);
  });

  it('neprodlouží rameno za jeho konec ani nezamění vnitřní lom za nároží', () => {
    expect(placeStreetPlaques({ ...j, arms: [{ ...east, length: 2 }] }, cornerWalls(rect(4, -14)))).toEqual([]);
    const bent = { ...east, pointAt: (s: number) => ({ x: s, z: 2 }) };
    expect(placeStreetPlaques({ ...j, arms: [bent] }, cornerWalls(rect(4, -14)))[0].roadZ).toBe(2);
    const recess = [0, 0, 12, 0, 12, 12, 7, 12, 7, 7, 5, 7, 5, 12, 0, 12];
    expect(cornerWalls(recess).some((wall) => wall.az === 7)).toBe(false);
  });

  it('posuzuje celý obdélník vůči podloubí, v metrech od začátku hrany', () => {
    const covered = cornerWalls(rect(4, -14), (edge, lo, hi) => edge === 2 && lo < 9.5 && hi > 9.5);
    expect(placeStreetPlaques(j, covered).find((p) => p.name === east.name)?.x).toBe(13.38); // pouze druhé nároží
  });

  it('nepřekrývá vyvýšený štít, sousední markýzu ani výše osazené domovní číslo', () => {
    const p = { x: 0, z: 0, nx: 0, nz: 1, y: 3.8 };
    expect(plaqueHitsShop(p, { ...p, width: 3.35, awning: false, y: 3.02 })).toBe(false);
    expect(plaqueHitsShop(p, { ...p, width: 3.35, awning: false, y: 3.14 })).toBe(true);
    expect(plaqueHitsShop(p, { x: -0.5, z: 0, nx: 1, nz: 0, width: 2, awning: true, y: 4.1 })).toBe(true);
    for (const blue of [false, true]) {
      expect(plaqueHitsAddress(p, { ...p, y: 2.15, blue })).toBe(false);
      expect(plaqueHitsAddress(p, { ...p, y: 3.55, blue })).toBe(true);
      expect(plaqueHitsAddress(p, { ...p, x: 0.8, y: 3.55, blue })).toBe(false);
    }
  });

  it('zachová diakritiku, dělí na mezerách a nekrátí dlouhé slovo', () => {
    const width = (s: string) => s.length;
    expect(streetNameLines('  Křižíkova  ', width, 15)).toEqual(['KŘIŽÍKOVA']);
    expect(streetNameLines('náměstí Jiřího z Poděbrad', width, 15)).toEqual(['NÁMĚSTÍ JIŘÍHO', 'Z PODĚBRAD']);
    expect(streetNameLines('Černokostelecká', width, 10)).toEqual(['ČERNOKOSTELECKÁ']);
    expect(streetNameLines('Černý Most Ⅲ', width, 15)).toEqual(['ČERNÝ MOST III']);
  });

  it('tabule zakrytá portálem se posune po téže stěně až za něj', () => {
    const wall = cornerWalls(rect(4, -14)).find((w) => w.az === -4 || w.dx !== 0)!;
    const covered = (x: number, z: number) => Math.hypot(x - wall.ax, z - wall.az) < 3;
    expect(pastPortal(wall, () => false)).toEqual([wall]);
    const moved = pastPortal(wall, covered).slice(1);
    expect(moved.length).toBeGreaterThan(3);
    for (const w of moved) {
      const along = Math.hypot(w.ax - wall.ax, w.az - wall.az);
      expect(along).toBeGreaterThan(2);
      expect(along + w.len).toBeCloseTo(wall.len); // zůstává na stejné stěně
      expect([w.nx, w.nz]).toEqual([wall.nx, wall.nz]);
    }
    expect(pastPortal(wall, () => true)).toEqual([wall]);
  });
});
