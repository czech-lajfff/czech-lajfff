import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { charlesTaxiExit, taxiExit, TAXI_EXIT_REACH } from '../../src/activities/taxiExit';
import { pointInRing } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { onRoad } from '../../src/transit/tramClearance';
import { PLAN } from '../../src/world/nationalTheatrePlan';
import { TOWERS } from '../../src/world/landmarkRules';

for (const key of ['nationalTheatre', 'nationalMuseum', 'rudolfinum']) it('taxi zastaví před budovou ' + key, () => {
  const site = TOWERS.find(t => t.key === key)!;
  const [x, z] = key === 'nationalTheatre' ? [-548.63307, 723.43832] : site.c;
  const tiles = [decodeTile(readFileSync(`public/data/world/t_${Math.floor(x / 500)}_${Math.floor(z / 500)}.bin`))];
  const { buildings, roads } = tiles[0];
  expect(buildings.some(b => pointInRing(x, z, b.p))).toBe(true);
  // Samotné úsečky stěn považují vnitřek za volný.
  const at = taxiExit(x, z, tiles, () => true)!;
  expect(buildings.some(b => pointInRing(at.x, at.z, b.p))).toBe(false);
  expect(onRoad(roads, at.x, at.z, .4)).toBe(false);
  expect(Math.hypot(at.x - x, at.z - z)).toBeLessThanOrEqual(TAXI_EXIT_REACH);
  if (key === 'nationalTheatre') {
    const c = Math.cos(site.a), s = Math.sin(site.a);
    const inside = (a: number, b: number) => pointInRing((a-site.c[0])*c + (b-site.c[1])*s, (b-site.c[1])*c - (a-site.c[0])*s, PLAN.flat());
    expect(inside(x, z)).toBe(true);
    expect(inside(at.x, at.z)).toBe(false);
  }
});

it('pokud není kam vystoupit, nenabídne ani původní bod', () => {
  expect(taxiExit(0, 0, [], () => false)).toBeNull();
});

it('na Karlově mostě volí osu dlažby, ani volný bod za zábradlím nestačí', () => {
  const lines = [{ pts: [-750, 114, -650, 114], heights: [11, 11], hw: 5 }];
  expect(charlesTaxiExit(lines, -700, 120, () => true)).toEqual({ x: -700, z: 114 });
  expect(charlesTaxiExit(lines, -700, 120, (_, z) => z > 119)).toBeNull();
});

it('na konci pěšiny u vody vystoupí s rezervou od hrany', () => {
  const path = { id: 1, t: 'footway', w: 2, p: new Float32Array([0, 0, 0, 14]) };
  expect(taxiExit(0, 17, [{ buildings: [], roads: [path] }], () => true)).toEqual({ x: 0, z: 12 });
});
