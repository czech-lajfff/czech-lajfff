import { describe, expect, it } from 'vitest';
import { initialDroneFlight, stepDroneFlight, type DroneFlightInput } from '../../src/vehicles/droneFlightLogic';

const input: DroneFlightInput = { position: { x: 0, y: 0, z: 0 }, home: { x: 0, y: 0, z: 0 }, groundY: 0, wind: { x: 0, y: 0, z: 0 }, battery: 'fly', command: 'none' };
describe('drone flight phases', () => {
  it('takes off, offers return and lands at home', () => {
    const takeoff = stepDroneFlight(initialDroneFlight(), { ...input, command: 'takeoff' });
    expect(takeoff.phase).toBe('takeoff');
    const flying = stepDroneFlight(takeoff, { ...input, position: { x: 10, y: 1.5, z: 0 } });
    expect(flying.phase).toBe('flying');
    expect(stepDroneFlight(flying, { ...input, battery: 'offer-return' }).offerReturn).toBe(true);
    const returning = stepDroneFlight(flying, { ...input, position: { x: 10, y: 1.5, z: 0 }, battery: 'return' });
    expect(returning.phase).toBe('returning');
    const landing = stepDroneFlight(returning, { ...input, position: { x: 0, y: 1.5, z: 0 } });
    expect(landing.phase).toBe('landing');
    expect(stepDroneFlight(landing, input).phase).toBe('landed');
  });
  it('lands immediately for critical battery and cannot take off while it remains critical', () => {
    const flying = { phase: 'flying' as const, offerReturn: false, reason: null };
    const landing = stepDroneFlight(flying, { ...input, position: { x: 0, y: 1, z: 0 }, battery: 'land' });
    expect(landing).toMatchObject({ phase: 'landing', reason: 'battery' });
    const landed = stepDroneFlight(landing, input);
    expect(stepDroneFlight(landed, { ...input, command: 'takeoff', battery: 'land' }).phase).toBe('landed');
    expect(stepDroneFlight(landed, { ...input, command: 'takeoff' }).phase).toBe('takeoff');
  });
  it('lands in place when a headwind prevents return', () => {
    const flying = { phase: 'flying' as const, offerReturn: false, reason: null };
    expect(stepDroneFlight(flying, { ...input, position: { x: 10, y: 3, z: 0 }, wind: { x: 9, y: 0, z: 0 }, battery: 'return' })).toMatchObject({ phase: 'landing', reason: 'headwind' });
  });
  it('honors manual landing and return', () => {
    const flying = { phase: 'flying' as const, offerReturn: false, reason: null };
    expect(stepDroneFlight(flying, { ...input, command: 'land', position: { x: 10, y: 2, z: 0 } }).phase).toBe('landing');
    expect(stepDroneFlight(flying, { ...input, command: 'return', position: { x: 10, y: 2, z: 0 } }).phase).toBe('returning');
  });
});
