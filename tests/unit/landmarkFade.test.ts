import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LandmarkField } from '../../src/world/ultra/landmarks/landmarkField';

describe('prolnutí běžného modelu s podrobným (Ultra)', () => {
  it('trvá 0,4 s při volání každý snímek, masky se doplňují a pak už skončí', () => {
    const entry = { center: new THREE.Vector3(), radius: 5, matrix: new THREE.Matrix4(), hidden: false, handoff: false, level: 0, levels: 1, parts: new Map() };
    const batches = { setCulled: vi.fn(), setLevel: vi.fn() };
    const lit = () => ({ door: { value: 0 }, lit: { value: 0 }, material: null });
    const live = { key: 'hus', at: { entry }, group: new THREE.Group(), ready: true, busy: false, mask: 16, trim: 16, near: false, close: false, hands: null, fails: 0, retryAt: 0, base: lit(), fine: null, far: null, farMesh: null, baseMesh: null, fineMesh: null, parts: [], triangles: 0 };
    const field = Object.assign(Object.create(LandmarkField.prototype), {
      on: true, live: new Map([['hus', live]]),
      ctx: { landmarks: { batches, placed: new Map([['hus', live.at]]), forceLod: null, orlojT: -1 }, view: () => ({ camera: new THREE.Vector3(20, 0, 0), hours: 12, day: { y: 2026, m: 12, d: 24, wd: 4 }, wet: 0, ice: 0 }) },
    }) as LandmarkField;
    expect(field.fading).toBe(false);
    field.update(1 / 60);
    expect(field.fading).toBe(true);
    let frames = 1;
    while (field.fading && frames < 200) {
      const k = live.base.door.value;
      if (k > 0) expect(batches.setLevel.mock.lastCall?.[2]).toBe(-k);
      field.update(1 / 60); frames++;
    }
    expect(frames / 60).toBeGreaterThan(0.38);
    expect(frames / 60).toBeLessThan(0.45);
    expect(live.base.door.value).toBe(0);
    expect(batches.setCulled).toHaveBeenLastCalledWith(entry, true);
  });
});
