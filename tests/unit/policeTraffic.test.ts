import { describe, expect, it } from 'vitest';
import {
  policeApproachSide, policeControlsCrossing, policeControlsNode, policePedestrianMayStart, policeStoppingDistance,
  policeVehicleMayProceed, type PoliceTrafficControl,
} from '../../src/roads/trafficLogic';

const control = (overrides: Partial<PoliceTrafficControl> = {}): PoliceTrafficControl => ({
  node: 7, nodes: [7, 8], ctrl: 7, x: 0, z: 0, radius: 5, heading: 0,
  gesture: 'stop', previous: null, revision: 1, ...overrides,
});

describe('police junction directions', () => {
  it('distinguishes front/back approaches from side approaches', () => {
    expect(policeApproachSide(0, 0)).toBe('back');
    expect(policeApproachSide(0, Math.PI)).toBe('front');
    expect(policeApproachSide(0, Math.PI / 2)).toBe('right');
    expect(policeApproachSide(0, -Math.PI / 2)).toBe('left');
    expect(policeVehicleMayProceed(control(), 0, 12, 0)).toBe(false);
    expect(policeVehicleMayProceed(control(), Math.PI, 12, 0)).toBe(false);
    expect(policeVehicleMayProceed(control(), Math.PI / 2, 12, 0)).toBe(true);
    expect(policeVehicleMayProceed(control(), -Math.PI / 2, 12, 0)).toBe(true);
  });

  it('Caution stops new entries and lets only a previously free flow clear when it cannot stop safely', () => {
    const caution = control({
      gesture: 'caution',
      previous: { kind: 'signals', greenHeadings: [Math.PI / 2, -Math.PI / 2] },
    });
    expect(policeVehicleMayProceed(caution, Math.PI / 2, 8, 8)).toBe(true);
    expect(policeVehicleMayProceed(caution, Math.PI / 2, 30, 8)).toBe(false);
    expect(policeVehicleMayProceed(caution, 0, 1, 0)).toBe(false);
    expect(policeVehicleMayProceed(control({ gesture: 'caution' }), Math.PI / 2, 0, 0)).toBe(false);
  });

  it('uses reaction and braking distance instead of a fixed phase timer', () => {
    expect(policeStoppingDistance(0)).toBe(0);
    expect(policeStoppingDistance(10, 2, 1)).toBe(35);
    expect(policeStoppingDistance(20, 2, 0)).toBe(100);
  });

  it('holds new pedestrian crossings during Caution and releases only the stopped axis', () => {
    expect(policePedestrianMayStart(control({ gesture: 'caution' }), Math.PI / 2)).toBe(false);
    expect(policePedestrianMayStart(control({ gesture: 'stop' }), Math.PI / 2)).toBe(true);
    expect(policePedestrianMayStart(control({ gesture: 'go' }), 0)).toBe(false);
  });

  it('limits instructions to nodes belonging to the controlled junction', () => {
    const active = control();
    expect(policeControlsNode(active, 7)).toBe(true);
    expect(policeControlsNode(active, 8)).toBe(true);
    expect(policeControlsNode(active, 9)).toBe(false);
  });

  it('matches nearby crosswalk nodes from the same signal controller only', () => {
    const active = control();
    expect(policeControlsCrossing(active, 18, 7, 0, 0)).toBe(true);
    expect(policeControlsCrossing(active, 18, 9, 0, 0)).toBe(false);
    expect(policeControlsCrossing(active, 18, 7, 30, 0)).toBe(false);
  });
});
