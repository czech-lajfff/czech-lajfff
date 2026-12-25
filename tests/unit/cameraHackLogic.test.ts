import { describe, expect, it } from 'vitest';
import {
  CAMERA_EFFECT_DURATION, CAMERA_HACK_RANGE, cameraSeesPoint, cameraState, selectJunctionCameras, selectMetroCameras,
  visibleCameraTargets,
} from '../../src/city/cameraHackLogic';

describe('fictional city-camera placement and witness rules', () => {
  it('selects one deterministic synthetic pole per road-grid cell from connected junctions', () => {
    const nodes = [
      { x: 10, z: 10, degree: 2 },
      { x: 20, z: 20, degree: 3 },
      { x: 30, z: 30, degree: 4 },
      { x: 540, z: 30, degree: 3 },
      { x: 900, z: 30, degree: 1 },
    ];
    const first = selectJunctionCameras(nodes, 500);
    expect(first).toEqual(selectJunctionCameras(nodes, 500));
    expect(first).toHaveLength(2);
    expect(first[0].id).toBe('junction:0:0:2');
    expect(Math.hypot(first[0].x - nodes[2].x, first[0].z - nodes[2].z)).toBeCloseTo(Math.hypot(4, 2));
    expect(first.every(camera => camera.kind === 'junction')).toBe(true);
  });

  it('moves the pole to the nearest free spot off the carriageway, or drops it when there is none', () => {
    const nodes = [{ x: 100, z: 100, degree: 4 }], free = (x: number, z: number) => Math.abs(x - 100) > 7 && Math.abs(z - 100) > 6;
    const [camera] = selectJunctionCameras(nodes, 500, free);
    expect(free(camera.x, camera.z)).toBe(true);
    expect(Math.hypot(camera.x - 104, camera.z - 102)).toBeLessThan(7);
    expect(Math.atan2(100 - camera.x, 100 - camera.z)).toBeCloseTo(camera.heading);
    expect(selectJunctionCameras(nodes, 500, () => false)).toEqual([]);
  });

  it('uses the nearest listed metro entrance, falling back only when none are listed', () => {
    const sites = selectMetroCameras([
      { id: 'A', name: 'Stanice A', x: 0, z: 0, entrances: [{ x: 100, z: 0 }, { x: 5, z: 4 }] },
      { id: 'B', name: 'Stanice B', x: 20, z: 20, entrances: [] },
    ]);
    expect(sites[0]).toMatchObject({ id: 'metro:A', x: 6.8, z: 5.8, targetX: 5, targetZ: 4, name: 'Stanice A' });
    expect(sites[1]).toMatchObject({ id: 'metro:B', x: 21.8, z: 21.8, targetX: 20, targetZ: 20 });
  });

  it('includes exactly 30 m, excludes obstacles, and sorts visible terminal targets by distance', () => {
    const base = { kind: 'junction' as const, heading: 0, targetX: 0, targetZ: 1, state: 'active' as const, remaining: 0 };
    const targets = [
      { ...base, id: 'farther', x: 0, z: 20 },
      { ...base, id: 'blocked', x: 2, z: 0 },
      { ...base, id: 'edge', x: CAMERA_HACK_RANGE, z: 0 },
      { ...base, id: 'outside', x: CAMERA_HACK_RANGE + 0.01, z: 0 },
    ];
    expect(visibleCameraTargets(targets, 0, 0, target => target.id !== 'blocked').map(target => target.id))
      .toEqual(['farther', 'edge']);
  });

  it('restores a temporary disable or loop at its exact game-clock deadline', () => {
    expect(CAMERA_EFFECT_DURATION).toBe(60);
    expect(cameraState({ action: 'disable', until: 160 }, 159.99).state).toBe('disabled');
    expect(cameraState({ action: 'disable', until: 160 }, 159.99).remaining).toBeCloseTo(0.01);
    expect(cameraState({ action: 'loop', until: 160 }, 160)).toEqual({ state: 'active', remaining: 0 });
  });

  it('witnesses only an active camera’s forward, unobstructed view sector', () => {
    const camera = { id: 'j:0', kind: 'junction' as const, x: 0, z: 0, heading: 0, targetX: 0, targetZ: 4 };
    expect(cameraSeesPoint(camera, { x: 0, z: 10 })).toBe(true);
    expect(cameraSeesPoint(camera, { x: 0, z: -10 })).toBe(false);
    expect(cameraSeesPoint(camera, { x: 0, z: 10 }, () => false)).toBe(false);
    expect(cameraSeesPoint(camera, { x: 0, z: 70 })).toBe(false);
  });
});
