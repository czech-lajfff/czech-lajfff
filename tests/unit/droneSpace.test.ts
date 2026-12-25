import { describe, expect, it } from 'vitest';
import { canDroneTakeoff, droneLanding, moveDroneSphere, type DroneSpaceQueries } from '../../src/vehicles/droneSpace';
const origin = { x: 0, y: 1, z: 0 };
const clear: DroneSpaceQueries = { surface: () => ({ y: 0, water: false }), covered: () => false, sweep: () => null, nearestShore: () => null };
describe('drone space', () => {
  it('requires outdoor walking and overhead clearance', () => {
    expect(canDroneTakeoff(origin, false, clear)).toBe('drone.takeoff.outdoors');
    expect(canDroneTakeoff(origin, true, { ...clear, covered: () => true })).toBe('drone.takeoff.covered');
    expect(canDroneTakeoff(origin, true, { ...clear, sweep: () => ({ fraction: 0.2, normal: { x: 0, y: -1, z: 0 } }) })).toBe('drone.takeoff.obstructed');
    expect(canDroneTakeoff(origin, true, clear)).toBeNull();
  });
  it('sweeps a long frame and slides along a wall', () => {
    const wall: DroneSpaceQueries = { ...clear, sweep: (from, to, radius) => to.x > 2 - radius && from.x < 2 - radius ? { fraction: (2 - radius - from.x) / (to.x - from.x), normal: { x: -1, y: 0, z: 0 } } : null };
    const p = moveDroneSphere(origin, { x: 80, y: 0, z: 10 }, wall);
    expect(p.x).toBeLessThanOrEqual(1.75); expect(p.z).toBeCloseTo(10);
  });
  it('lands on terrain, finds a nearby shore or reports loss', () => {
    expect(droneLanding(origin, clear)).toEqual({ kind: 'land', position: { x: 0, y: 0, z: 0 } });
    const water: DroneSpaceQueries = { ...clear, surface: x => ({ y: 2, water: x < 5 }), nearestShore: () => ({ x: 5, y: 0, z: 0 }) };
    expect(droneLanding(origin, water)).toEqual({ kind: 'shore', position: { x: 5, y: 2, z: 0 } });
    expect(droneLanding(origin, { ...water, nearestShore: () => null })).toEqual({ kind: 'lost' });
    expect(droneLanding(origin, { ...water, nearestShore: () => ({ x: 61, y: 0, z: 0 }) })).toEqual({ kind: 'lost' });
  });
});
