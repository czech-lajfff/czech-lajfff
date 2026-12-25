import { describe, expect, it } from 'vitest';
import {
  TITLE_FLIGHT_DURATION_MS, titleFlightAllowed, titleFlightPosition, titleFlightProgress, titlePanoramaHeight,
} from '../../src/ui/titleTransition';

describe('přelet kamery úvodní obrazovky', () => {
  it('trvá nejvýše 2,4 sekundy a plynule zpomaluje na obou koncích', () => {
    expect(titleFlightProgress(0)).toBe(0);
    expect(titleFlightProgress(TITLE_FLIGHT_DURATION_MS / 2)).toBeCloseTo(0.5);
    expect(titleFlightProgress(TITLE_FLIGHT_DURATION_MS)).toBe(1);
    expect(titleFlightProgress(TITLE_FLIGHT_DURATION_MS * 2)).toBe(1);
    expect(titleFlightProgress(-1)).toBe(0);
  });

  it('provede oblouk mezi panoramatem a kamerou hráče bez změny koncových bodů', () => {
    const from = { x: -720, y: 300, z: -680 };
    const to = { x: 25, y: 8, z: 15 };
    expect(titleFlightPosition(from, to, 0)).toEqual(from);
    expect(titleFlightPosition(from, to, 1)).toEqual(to);
    const middle = titleFlightPosition(from, to, 0.5);
    expect(middle.x).toBeCloseTo((from.x + to.x) / 2);
    expect(middle.z).toBeCloseTo((from.z + to.z) / 2);
    expect(middle.y).toBeGreaterThan((from.y + to.y) / 2);
  });

  it('neanimuje při omezeném pohybu ani na nízkou kvalitu', () => {
    expect(titleFlightAllowed('medium', false)).toBe(true);
    expect(titleFlightAllowed('high', false)).toBe(true);
    expect(titleFlightAllowed('low', false)).toBe(false);
    expect(titleFlightAllowed('medium', true)).toBe(false);
  });

  it('snižuje panorama v husté mlze a pod nízkou oblačnost', () => {
    const clear = titlePanoramaHeight(0, 0.08);
    expect(clear).toBe(300);
    expect(titlePanoramaHeight(0.9, 0)).toBeLessThan(90);
    expect(titlePanoramaHeight(0, 0.9)).toBeLessThan(90);
    expect(titlePanoramaHeight(0, 0.8)).toBeLessThan(clear);
    expect(titlePanoramaHeight(0.9, 0.9)).toBeGreaterThan(0);
  });
});
