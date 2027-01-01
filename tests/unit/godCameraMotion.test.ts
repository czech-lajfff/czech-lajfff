import { describe, expect, it } from 'vitest';
import {
  approachCameraSpeed, cameraEdgeSpeed, cameraSpeed, CAMERA_MAX_SPEED, CAMERA_MIN_SPEED, CAMERA_SPEED_STEPS,
} from '../../src/modes/godCameraMotion';

describe('let volné kamery', () => {
  it('nabízí plynulou stupnici od chůze po rychlý přelet', () => {
    expect(cameraSpeed(0)).toBe(CAMERA_MIN_SPEED);
    expect(cameraSpeed(CAMERA_SPEED_STEPS)).toBeCloseTo(CAMERA_MAX_SPEED);
    expect(cameraSpeed(12)).toBeGreaterThan(cameraSpeed(11));
    expect(cameraSpeed(12)).toBeLessThan(cameraSpeed(13));
  });

  it('plynule zrychlí i zpomalí při různé délce snímku', () => {
    const first = approachCameraSpeed(0, 100, 1 / 60);
    const second = approachCameraSpeed(first, 100, 1 / 60);
    expect(first).toBeGreaterThan(0);
    expect(second).toBeLessThan(100);
    expect(second).toBeCloseTo(approachCameraSpeed(0, 100, 1 / 30));
    expect(approachCameraSpeed(second, 0, 1 / 60)).toBeLessThan(second);
  });

  it('před hranou zpomalí a dovolí hned odletět zpět', () => {
    expect(cameraEdgeSpeed(880, 100, 0, 1000)).toBe(100);
    expect(cameraEdgeSpeed(970, 100, 0, 1000)).toBeLessThan(100);
    expect(cameraEdgeSpeed(990, 100, 0, 1000)).toBeLessThan(cameraEdgeSpeed(970, 100, 0, 1000));
    expect(cameraEdgeSpeed(1000, 100, 0, 1000)).toBe(0);
    expect(cameraEdgeSpeed(1000, -100, 0, 1000)).toBe(-100);
  });
});
