import { describe, expect, it } from 'vitest';
import type { BuildingRec, RoadRec } from '../../src/data/types';
import { beforeDoor, insideBuilding, placeMetroSign, SIGN_WALL } from '../../src/transit/metroSigns';
import { onRoad } from '../../src/transit/tramClearance';

const box = (x0: number, z0: number, x1: number, z1: number, extra: Partial<BuildingRec> = {}): BuildingRec =>
  ({ id: 1, h: 12, p: Float32Array.of(x0, z0, x1, z0, x1, z1, x0, z1), ...extra }) as BuildingRec;
const road = (p: number[], t: string, w: number): RoadRec => ({ id: 2, p: Float32Array.from(p), t, w }) as RoadRec;

describe('značka metra u vchodu uvnitř domu', () => {
  const house = box(-20, -10, 20, 10);
  // ulice před jižním průčelím: chodník z 10 do 13, vozovka 13–19
  const street = road([-60, 16, 60, 16], 'residential', 6);

  it('vchod mimo domy zůstane na místě', () => {
    expect(placeMetroSign(0, 12, { buildings: [house], roads: [street] })).toEqual({ x: 0, z: 12 });
  });

  it('stojí venku na chodníku, ne ve zdi, ve vozovce ani přede dveřmi', () => {
    for (let x = -18; x <= 18; x += 1.5) {
      const s = placeMetroSign(x, 6, { buildings: [house], roads: [street] })!;
      expect(insideBuilding([house], s.x, s.z)).toBe(false);
      // odstup od nejbližší zdi, u kraje průčelí smí značka stát i za rohem
      expect(Math.hypot(Math.max(0, Math.abs(s.x) - 20), Math.max(0, Math.abs(s.z) - 10))).toBeGreaterThanOrEqual(SIGN_WALL - 1e-6);
      expect(onRoad([street], s.x, s.z, 0.3)).toBe(false);
      expect(beforeDoor(house, s.x, s.z)).toBe(false);
      expect(Math.hypot(s.x - x, s.z - 6)).toBeLessThan(9);
    }
  });

  it('chodník má přednost před bližší volnou plochou za domem', () => {
    const s = placeMetroSign(0, -1, { buildings: [house], roads: [street] })!;
    expect(s.z).toBeGreaterThan(10);
  });

  it('nestaví na dvůr, do druhé značky ani na zakázané místo', () => {
    const yard = box(-20, -10, 20, 10, { holes: [Float32Array.of(-4, -4, 4, -4, 4, 4, -4, 4)] });
    const first = placeMetroSign(0, 6, { buildings: [yard], roads: [street] })!;
    expect(first.z).toBeGreaterThan(10);
    const second = placeMetroSign(0, 6, { buildings: [yard], roads: [street], taken: [first] })!;
    expect(Math.hypot(second.x - first.x, second.z - first.z)).toBeGreaterThanOrEqual(2);
    expect(placeMetroSign(0, 6, { buildings: [yard], roads: [street], blocked: () => true })).toBeNull();
  });

  it('vchody hluboko ve velké hale sdílejí značku u průčelí', () => {
    const hall = box(-40, -60, 40, 10);
    const first = placeMetroSign(0, -8, { buildings: [hall], roads: [street] })!;
    expect(first.z).toBeGreaterThan(10);
    expect(placeMetroSign(6, -10, { buildings: [hall], roads: [street], taken: [first] })).toEqual(first);
  });

  it('střecha vysoko nad značkou nevadí', () => {
    expect(placeMetroSign(0, 0, { buildings: [box(-5, -5, 5, 5, { minH: 6 })], roads: [] })).toEqual({ x: 0, z: 0 });
  });
});
