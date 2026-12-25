// Místo označníku a čekajících na zastávce tramvaje: ostrůvek, jinak chodník, nikdy vozovka ani průjezd.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { Polyline } from '../../src/core/util';
import type { RoadRec, TileData, TransitData } from '../../src/data/types';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { roadTrack } from '../../src/transit/laneShift';
import { waitSlot } from '../../src/transit/stopCrowd';
import { rightOf } from '../../src/transit/trackGeom';
import { stopsAlong } from '../../src/transit/transitMotion';
import { housesNear, inHouse, islandTriangles, onIsland, roadsNear, standOffset, tramPole, tramStand } from '../../src/transit/stopStand';

// kolej podél osy z v x = 0, vozovka 2–9 m vpravo od ní (střed 5,5 m, šířka 7 m)
const road = { id: 1, t: 'secondary', w: 7, p: [5.5, -60, 5.5, 60] } as unknown as RoadRec;
const isle = [1.5, -20, 4, -20, 1.5, 20, 4, -20, 4, 20, 1.5, 20];
const world = (islands?: number[]) => ({ tiles: { get: () => ({ data: { roads: [road] }, islands }) }, tramClear: { blocked: (x: number) => Math.abs(x) < 1.4 } });

describe('místo na zastávce tramvaje', () => {
  it('bez ostrůvku stojí lidé i označník na chodníku za vozovkou', () => {
    const p = tramStand(world(), 0, 0, 1, 0, 3.2)!;
    expect(p.x).toBeGreaterThan(9); expect(p.x).toBeLessThan(9.6);
    expect(tramPole(world(), 0, 0, 1, 0, 2.7)!.x).toBeCloseTo(p.x);
  });
  it('s ostrůvkem na něm, i když zasahuje do vozovky, a co nejblíž chtěnému místu', () => {
    const p = tramStand(world(isle), 0, 0, 1, 0, 3.2)!;
    expect(Math.abs(p.x - 3.2)).toBeLessThan(0.11);
    expect(tramStand(world(isle), 0, 0, 1, 0, 6)!.x).toBeLessThan(4);
    // za koncem ostrůvku zase na chodník
    expect(tramStand(world(isle), 0, 30, 1, 0, 3.2)!.x).toBeGreaterThan(9);
  });
  it('široké nástupiště mimo vozovku místo nemění, bez místa vrátí null a označník hledá vedle', () => {
    expect(standOffset(0, 0, 1, 0, 3, () => false, () => true)).toBe(3);
    expect(standOffset(0, 0, 1, 0, 3, () => false, () => false)).toBeNull();
    const w = { tiles: { get: () => ({ data: { roads: [] } }) }, tramClear: { blocked: (_x: number, z: number) => Math.abs(z) < 3 } };
    expect(tramStand(w, 0, 0, 1, 0, 3)).toBeNull();
    expect(Math.abs(tramPole(w, 0, 0, 1, 0, 3)!.z)).toBeGreaterThanOrEqual(3);
  });
  it('označník se nedotkne průjezdu ani okrajem, dům z třetí dlaždice místo zabere (#1408)', () => {
    const gauge = { tiles: { get: () => ({ data: { roads: [] } }) }, tramClear: { blocked: (x: number, _z: number, r: number) => Math.abs(x) < 2.6 + r } };
    // místo, kde v průjezdu není, označník nemění
    expect(tramPole(gauge, 0, 0, 1, 0, 3.1)!.x).toBeCloseTo(3.1);
    // stojící se vejde, sloupek by okrajem zasáhl do průjezdu: posune se podél nástupiště
    const tight = { ...gauge, tramClear: { blocked: (x: number, z: number, r: number) => Math.abs(x) < 2.6 || (r > 0 && Math.abs(z) < 3) } };
    expect(tramStand(tight, 0, 0, 1, 0, 3.1)!.z).toBe(0);
    expect(Math.abs(tramPole(tight, 0, 0, 1, 0, 3.1)!.z)).toBeGreaterThanOrEqual(3);
    // zastávka 1 m od rohu dlaždice, nástup podél její hrany: dům leží v sousední dlaždici za hranou
    const house = { id: 1, t: 'yes', h: 10, p: [500, 502, 510, 502, 510, 495, 500, 495] };
    const corner = { tiles: { get: (key: string) => ({ data: { roads: [], buildings: key === '1,1' ? [house] : [] } }) } };
    expect(tramStand(corner as never, 499, 499, 1, 0, 3)).toMatchObject({ x: expect.any(Number) });
    expect(tramStand(corner as never, 499, 499, 1, 0, 3)!.x).toBeGreaterThan(510);
  });
  it('za holým pruhem vedle vozovky stojí na chodníku podél ulice, ne na přechodu ani daleko', () => {
    const walk = (x: number, z = 60) => ({ id: 2, t: 'footway', w: 2.5, p: [x, -z, x, z] }) as unknown as RoadRec, cross = { id: 3, t: 'footway', w: 2.5, p: [0, 0, 20, 0] } as unknown as RoadRec;
    const at = (...roads: RoadRec[]) => tramStand({ ...world(), tiles: { get: () => ({ data: { roads: [road, ...roads] } }) } }, 0, 0, 1, 0, 3.2)!.x;
    expect(at(walk(12.5))).toBeGreaterThan(11.4); expect(at(walk(12.5))).toBeLessThan(12.6);
    // kdo chce stát dál od koleje, stojí i na chodníku dál od hrany; do domu se nestoupá
    const stand = (want: number, buildings: unknown[] = []) => tramStand({ ...world(), tiles: { get: () => ({ data: { roads: [road, walk(12.5)], buildings: buildings as never } }) } }, 0, 0, 1, 0, want)!.x;
    expect(stand(3.5) - stand(2.6)).toBeCloseTo(0.9, 1);
    const house = { t: 'yes', p: [11, -9, 20, -9, 20, 9, 11, 9] };
    expect(stand(3.2, [house])).toBeLessThan(9.8); for (const free of [{ t: 'roof' }, { minH: 4.3 }]) expect(stand(3.2, [{ ...house, ...free }])).toBeGreaterThan(11.4);
    expect(at(cross)).toBeLessThan(9.8); expect(at(walk(18))).toBeLessThan(9.8);
    expect(at(walk(10.2))).toBeLessThan(10.2);
  });
  it('z geometrie silnic vybere jen zvýšené plochy ve vozovce u zastávky', () => {
    const quad = (x0: number, x1: number, kind: number) => ({ position: [x0, 0, -5, x1, 0, -5, x0, 0, 5], road: [0, 0, 0, kind << 8, 0, 0, 0, kind << 8, 0, 0, 0, kind << 8], index: [0, 1, 2] });
    const t = islandTriangles([quad(2, 5, 1), null, quad(10, 12, 1), quad(4, 6, 0)], [road], [{ x: 0, z: 0 }], (k) => k === 1);
    expect(t).toHaveLength(6);
    expect(onIsland(t, 2.5, -4)).toBe(true); expect(onIsland(t, 11, -4)).toBe(false);
    expect(islandTriangles([quad(2, 5, 1)], [road], [{ x: 0, z: 300 }], () => true)).toHaveLength(0);
    expect(roadsNear([road], 40, 0, 10)).toHaveLength(0);
  });
});

it('na zastávkách Odra a Zhořelecká, kde chodník vede obrysem domu, se nečeká uvnitř', () => {
  const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData, tiles = new Map<string, { data: TileData } | undefined>();
  const get = (k: string) => {
    if (!tiles.has(k)) { const [x, z] = k.split(',').map(Number), f = `public/data/world/${tileFile(x, z)}`; tiles.set(k, existsSync(f) ? { data: decodeTile(readFileSync(f)) } : undefined); }
    return tiles.get(k);
  };
  const seen = new Set<string>();
  for (const r of transit.routes) if (r.mode === 'bus') for (const v of r.variants) {
    if (!v.stops.some((s) => /^(Odra|Zhořelecká)$/.test(s.name))) continue;
    const track = new Polyline(roadTrack(r, v)), at = stopsAlong(track, v.stops);
    for (const [i, s] of v.stops.entries()) if (/^(Odra|Zhořelecká)$/.test(s.name)) for (let k = 0; k < 12; k++) {
      const [x, z, h] = track.sample(at[i]), [rx, rz] = rightOf(h), w = waitSlot(k, 'bus', (k % 4) / 3);
      const p = tramStand({ tiles: { get } }, x - Math.sin(h) * w.along, z - Math.cos(h) * w.along, rx, rz, w.side);
      const data = p && get(`${Math.floor(p.x / 500)},${Math.floor(p.z / 500)}`)?.data;
      if (!data) continue;
      seen.add(s.name); expect(inHouse(housesNear(data.buildings, p.x, p.z, 1), p.x, p.z), `${s.name} ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBe(false);
    }
  }
  expect([...seen].sort()).toEqual(['Odra', 'Zhořelecká']);
});
