import { expect, it } from 'vitest';
import { besideCar } from './besideCar';

it('odstup od auta se měří k obrysu, ne ke středu', () => {
  const car = { x: 10, z: 5, h: Math.PI / 2 };
  expect(besideCar(car, { x: 10, z: 7 })).toBeCloseTo(1.1);
  expect(besideCar(car, { x: 13, z: 5 })).toBeCloseTo(0.75);
  expect(besideCar(car, { x: 11, z: 5.5 })).toBe(0);
  expect(besideCar({ ...car, h: 0 }, { x: 10, z: 7 })).toBe(0);
});
