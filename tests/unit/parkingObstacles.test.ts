import { expect, it } from 'vitest';
import { filterParkingTrees, parkingIntersectsCircle, parkingNeighbourKeys, ParkingIndex, PARKING_HALF_LENGTH, PARKING_HALF_WIDTH } from '../../src/vehicles/parkingObstacles';

it('tests oriented longest-car footprints including a trunk and 0.2 m margin', () => {
  expect(parkingIntersectsCircle(0, 0, 0, 0, PARKING_HALF_LENGTH + .18, .19)).toBe(true);
  expect(parkingIntersectsCircle(0, 0, 0, 0, PARKING_HALF_LENGTH + .20, .19)).toBe(false);
  expect(parkingIntersectsCircle(0, 0, Math.PI / 2, PARKING_HALF_LENGTH + .18, 0, .19)).toBe(true);
  expect(parkingIntersectsCircle(0, 0, 0, PARKING_HALF_WIDTH + .18, PARKING_HALF_LENGTH + .18, .19)).toBe(false);
});

it('filters a trunk from the neighbouring tile and indexes the same remaining slots', () => {
  const cars = Float32Array.of(499, 0, Math.PI / 2, 490, 0, Math.PI / 2);
  expect(parkingNeighbourKeys(cars, 0, 0, 500)).toContain('1,0');
  const filtered = filterParkingTrees(cars, [Float32Array.of(501, 0)]);
  expect(Array.from(filtered)).toEqual(Array.from(cars.slice(3)));
  const index = new ParkingIndex([filtered, Float32Array.of(503, 0, 0)]);
  expect(index.conflicts(503, 0)).toEqual(['5030,0']);
  expect(index.conflicts(499, 0)).toEqual([]);
});
