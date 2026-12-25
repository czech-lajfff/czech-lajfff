import { expect, it } from 'vitest';
import { closureCones } from './cones';

const street = (s: number) => ({ x: 0, z: s, h: 0 }); // ulice k jihu

it('kužely přehradí ulici po obou stranách zásahu', () => {
  const c = closureCones(street, 120, 60, 6, { x: 0, z: 50 });
  expect(c).toHaveLength(8);
  expect([...new Set(c.map(p => p.z))]).toEqual([32, 88]);
  expect(Math.max(...c.map(p => Math.abs(p.x)))).toBeCloseTo(2.5);
});

it('nestojí ve voze ani u ohně na konci krátké ulice', () => {
  expect(new Set(closureCones(street, 120, 60, 6, { x: 0, z: 30 }).map(p => p.z))).toEqual(new Set([88]));
  expect(new Set(closureCones(street, 40, 9, 6, { x: 0, z: 15 }).map(p => p.z))).toEqual(new Set([36]));
});
