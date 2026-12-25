import { describe, expect, it } from 'vitest';
import { DroneFlight } from '../../src/vehicles/DroneFlight';
import type { DroneSpaceQueries } from '../../src/vehicles/droneSpace';
import type { DroneInput } from '../../src/vehicles/droneModel';

const input: DroneInput = { forward: 0, right: 0, vertical: 0, yaw: 0, wind: { x: 0, y: 0, z: 0 } };
const clear: DroneSpaceQueries = { surface: () => ({ y: 0, water: false }), covered: () => false, sweep: () => null, nearestShore: () => null };

describe('samostatný režim letu dronu', () => {
  it('nedovolí vzlet pod stropem', () => {
    const flight = new DroneFlight({ x: 0, y: 0.3, z: 0 }, { ...clear, covered: () => true });
    expect(flight.takeoff(true)).toBe(false);
    expect(flight.takeoffFailure).toBe('drone.takeoff.covered');
    expect(flight.mode.phase).toBe('stowed');
    flight.dispose();
  });
  it('při dlouhém snímku nepřejde přes stěnu', () => {
    const wall: DroneSpaceQueries = { ...clear, sweep: (from, to, radius) => to.x > 2 - radius && from.x < 2 - radius
      ? { fraction: (2 - radius - from.x) / (to.x - from.x), normal: { x: -1, y: 0, z: 0 } } : null };
    const flight = new DroneFlight({ x: 0, y: 3, z: 0 }, wall);
    flight.mode = { phase: 'flying', offerReturn: false, reason: null };
    flight.state.velocity.x = 8;
    flight.update(5, { ...input, right: -1 });
    expect(flight.state.position.x).toBeLessThanOrEqual(1.75);
    flight.dispose();
  });
  it('při nízké baterii zahájí návrat', () => {
    const flight = new DroneFlight({ x: 0, y: 2, z: 0 }, clear, 0.06);
    flight.state.position.x = 200;
    flight.mode = { phase: 'flying', offerReturn: false, reason: null };
    flight.update(0.1, input);
    expect(flight.mode.phase).toBe('returning');
    expect(flight.state.velocity.x).toBeLessThan(0);
    flight.dispose();
  });
  it('uprostřed řeky s vybitou baterií neklesá a dá se dovést k břehu', () => {
    const river: DroneSpaceQueries = { ...clear, surface: x => ({ y: 0, water: x < 80 }), nearestShore: p => p.x > 25 ? { x: 80, y: 0, z: 0 } : null };
    const flight = new DroneFlight({ x: 0, y: 12, z: 0 }, river, 0.04);
    flight.mode = { phase: 'flying', offerReturn: false, reason: null };
    for (let i = 0; i < 60; i++) flight.update(1 / 20, { ...input, forward: 0, right: 1, vertical: -1 });
    expect(flight.mode).toMatchObject({ phase: 'landing', reason: 'battery' });
    expect(flight.state.position.y).toBeGreaterThan(11);
    expect(Math.abs(flight.state.position.x)).toBeGreaterThan(5);
    flight.dispose();
  });
  it('při přistání nad vodou vyhledá břeh a dosedne na něm', () => {
    const water: DroneSpaceQueries = {
      surface: x => ({ y: 0, water: x < 2 }), covered: () => false,
      nearestShore: () => ({ x: 2, y: 0, z: 0 }),
      sweep: (from, to, radius) => to.y < radius && from.y >= radius
        ? { fraction: (from.y - radius) / (from.y - to.y), normal: { x: 0, y: 1, z: 0 } } : null,
    };
    const flight = new DroneFlight({ x: 0, y: 3, z: 0 }, water);
    flight.mode = { phase: 'flying', offerReturn: false, reason: null };
    flight.update(0.1, input, 'land');
    for (let i = 0; i < 1000 && flight.mode.phase !== 'landed'; i++) flight.update(0.1, input);
    expect(flight.mode.phase).toBe('landed');
    expect(flight.state.position.x).toBeGreaterThanOrEqual(2);
    expect(flight.state.position.y).toBeLessThan(0.4);
    flight.dispose();
  });
});
