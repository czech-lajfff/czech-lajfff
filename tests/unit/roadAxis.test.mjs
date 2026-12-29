import { expect, test } from 'vitest';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { at, plansFor, project, roadIndex, roadMargin } from '../lib/road-axis.mjs';

const both = EDGE.CAR_F | EDGE.CAR_B;
const spot = { wayId: 20, x: 30, z: 15, laneOff: 1 };

function network(flags = both) {
  // 0 → (30, 0) → 1 → 2 → 3. Hrana 4 ← 1 je v protisměru pro nájezd.
  return roadIndex({
    nodes: { x: [0, 30, 30, 30, 30], z: [0, 10, 20, 70, -50] },
    ways: { id: [10, 20, 30, 40], w: [6, 6, 6, 6] },
    edges: {
      a: [0, 1, 2, 1], b: [1, 2, 3, 4], way: [0, 1, 2, 3],
      flags: [both, flags, both, EDGE.CAR_F], shapeStart: [0, 1, 1, 1, 1],
    },
    shape: [30, 0],
  });
}

test('rozjezd měří po oblouku přes uzel a mezilehlý bod, opačně jede vpravo', () => {
  const [fwd, bwd] = plansFor(network(), spot, 40, 12);
  expect(at(fwd, -40)).toMatchObject({ x: 5, z: 1, wayId: 10 });
  expect(at(fwd, -5)).toMatchObject({ x: 29, z: 10 });
  expect(at(bwd, -40)).toMatchObject({ x: 31, z: 55, wayId: 30 });
  const { p, t } = project(fwd.parts, { x: 20, z: 1 });
  expect(p.s + t).toBe(-25);
});

test('rozhodují příznaky auta včetně jednosměrky proti orientaci OSM', () => {
  expect(plansFor(network(EDGE.CAR_B), spot, 40, 12).map(r => r.dir)).toEqual(['bwd']);
  expect(plansFor(network(EDGE.CAR_F), spot, 40, 12).map(r => r.dir)).toEqual(['fwd']);
  expect(() => plansFor(network(EDGE.FOOT), spot, 40, 12)).toThrow(/mimo silnici/);
});

test('konec silnice se neprodlouží přímkou a vzdálená sonda je chyba', () => {
  const [plan] = plansFor(network(), { ...spot, wayId: 10, x: 1, z: 0 }, 40, 12);
  expect(plan.start).toBe(-1);
  expect(plan.tooShort).toBe(true);
  expect(() => plansFor(network(), { ...spot, x: 40 }, 40, 12)).toThrow(/mimo silnici/);
});

test('jiná vozovka v křížení nezachrání start mimo vybranou silnici', () => {
  const roads = [{ id: 1, p: [0, 0, 10, 0], w: 4 }, { id: 2, p: [5, -8, 5, 8], w: 6 }];
  expect(roadMargin(roads, 1, { x: 5, z: 3 })).toBe(-1);
  expect(roadMargin(roads, 1, { x: 5, z: 1 })).toBe(1);
  expect(roadMargin(roads, 1, { x: 13, z: 0 })).toBe(-1);
});
