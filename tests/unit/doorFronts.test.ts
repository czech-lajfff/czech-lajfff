import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { describe, expect, it } from 'vitest';
import { doorsOfBuilding, drawnDoors, nearestDrawnDoor, packDrawnDoors } from '../../src/world/doorFronts';
import { buildingGrid, type PlacedBuilding } from '../../src/world/buildingGeometry';

const house = (extra: Partial<PlacedBuilding> = {}) => ({ rec: { id: 7, h: 14, p: [0, 0, 15, 0, 15, 12, 0, 12], t: 'house' }, base: 0, top: 14, ...extra }) as unknown as PlacedBuilding;

describe('nakreslené dveře', () => {
  it('leží na obrysu a normála míří ven', () => {
    const doors = drawnDoors(house());
    expect(doors.length).toBeGreaterThanOrEqual(4);
    for (const d of doors) {
      expect([d.x, d.x - 15, d.z, d.z - 12].some(v => Math.abs(v) < 1e-6)).toBe(true);
      const x = d.x + d.nx * .5, z = d.z + d.nz * .5;
      expect(x > 0 && x < 15 && z > 0 && z < 12).toBe(false);
    }
  });

  it('dům u Saských schodů vynechá dveře v rameni a zachová dveře na ostatních stěnách', () => {
    const tile = decodeTile(readFileSync('public/data/world/t_-3_0.bin'));
    const rec = tile.buildings.find(b => b.id === 27799468)!;
    const original = drawnDoors(house({ rec: { ...rec, id: 7 } }));
    const doorAtStair = original.find(d => d.nx > 0.99 && d.z > 40 && d.z < 47)!;
    expect(doorAtStair).toBeDefined();
    expect(drawnDoors(house({ rec }))).toEqual(original.filter(d => d !== doorAtStair));
  });

  it('podloubí má dveře v zadní stěně, ne nad oblouky', () => {
    const doors = drawnDoors(house({ arcades: [{ edge: 0, t0: 0, t1: 15, depth: 3 }] })).filter(d => d.nz < -.9);
    expect(doors.length).toBeGreaterThan(0);
    for (const d of doors) expect(d.z).toBeCloseTo(3);
  });

  it('domy bez bodu zájmu poblíž se neposílají a vzdálené dveře se nenabídnou', () => {
    expect(packDrawnDoors([house()], [{ x: 200, z: 0 }], () => false)).toHaveLength(0);
    const fronts = packDrawnDoors([house()], [{ x: 7, z: 0 }], () => false), [d] = drawnDoors(house());
    expect(nearestDrawnDoor(fronts, d.x + d.nx * .9, d.z + d.nz * .9)).toMatchObject({ nx: d.nx, nz: d.nz });
    expect(nearestDrawnDoor(fronts, d.x + d.nx * 9, d.z + d.nz * 9)).toBeNull();
    expect(nearestDrawnDoor(undefined, 0, 0)).toBeNull();
  });

  it('dveře ve společné zdi vynechá a vstup najde dveře svého domu od nejbližších', () => {
    const next = house({ rec: { id: 8, h: 14, p: [15, 0, 30, 0, 30, 12, 15, 12], t: 'house' } } as unknown as Partial<PlacedBuilding>);
    const pair = [house(), next], fronts = packDrawnDoors(pair, [{ x: 15, z: -3 }], buildingGrid(pair).inOther);
    for (let i = 0; i < fronts.length; i += 5) expect(Math.abs(fronts[i + 1] - 15)).toBeGreaterThan(.1);
    const doors = doorsOfBuilding(fronts, 1, 15, 0, 12);
    expect(doors.length).toBeGreaterThan(0);
    expect(doors.every(d => d.x > 15)).toBe(true);
    const away = doors.map(d => Math.hypot(d.x - 15, d.z));
    expect(away).toEqual([...away].sort((a, b) => a - b));
    expect(doorsOfBuilding(fronts, 1, 15, -40, 12)).toHaveLength(0);
  });
});
