import { describe, expect, it } from 'vitest';
import { cameraArmLimit, cameraBoxHitDistance, cameraBoxClearFraction, type CameraBasis, type CameraBox } from '../../src/player/cameraObstruction';
import { Collision } from '../../src/world/Collision';

const eye = { x: 0, y: 1.7, z: 0 };
const basis: CameraBasis = {
  orbit: { x: 0, y: 0, z: 1 }, forward: { x: 0, y: 0, z: -1 },
  right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 },
};
const box = (x: number, z: number, width: number, length: number, bottom = 0, top = 2.2, heading = 0): CameraBox =>
  ({ x, y: bottom, z, width, length, bottom, top, heading });
const clear = () => null;

describe('cameraArmLimit', () => {
  it('ponechá rameno plné, když je volno', () => {
    expect(cameraArmLimit(eye, basis, 6, 62, 16 / 9, 0.3, clear)).toBe(6);
  });

  it('pět paprsků chrání střed i rohy blízké ořezové roviny', () => {
    const narrowPost = box(0.15, 3, 0.12, 0.12);
    const limit = cameraArmLimit(eye, basis, 6, 62, 16 / 9, 0.3, clear, [narrowPost]);
    expect(limit).toBeLessThan(3.2);
    expect(limit).toBeGreaterThan(2.5);
  });

  it('šířka ořezové roviny vychází z FOV a near', () => {
    const sidePost = box(0.25, 3, 0.09, 0.12);
    const narrow = cameraArmLimit(eye, basis, 6, 30, 1, 0.3, clear, [sidePost]);
    const wide = cameraArmLimit(eye, basis, 6, 100, 1, 0.3, clear, [sidePost]);
    expect(narrow).toBe(6);
    expect(wide).toBeLessThan(narrow);
  });

  it('výškový rozsah nechá nízkou zídku pod záběrem', () => {
    const lowWall = box(0, 3, 4, 0.15, 0, 1.2);
    expect(cameraArmLimit(eye, basis, 6, 62, 16 / 9, 0.3, clear, [lowWall])).toBe(6);
  });

  it('rohy úzké ulice i vnitřní roh zastaví boční paprsky', () => {
    const narrowStreet = [box(-0.42, 4.5, 0.2, 5), box(0.42, 4.5, 0.2, 5)];
    const narrow = cameraArmLimit(eye, basis, 6, 62, 16 / 9, 0.3, clear, narrowStreet);
    expect(narrow).toBeLessThan(6);

    const diagonal: CameraBasis = {
      orbit: { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 },
      forward: { x: -Math.SQRT1_2, y: 0, z: -Math.SQRT1_2 },
      right: { x: Math.SQRT1_2, y: 0, z: -Math.SQRT1_2 },
      up: { x: 0, y: 1, z: 0 },
    };
    const corner = [box(3, 1.5, 0.2, 3, 0, 2.2, 0), box(1.5, 3, 0.2, 3, 0, 2.2, Math.PI / 2)];
    expect(cameraArmLimit(eye, diagonal, 6, 62, 16 / 9, 0.3, clear, corner)).toBeLessThan(4.5);
  });

  it('protíná natočený obdélník vozidla přesně a respektuje jeho výšku', () => {
    const van = box(3, 3, 2.2, 5.2, 0, 2.3, Math.PI / 4);
    expect(cameraBoxHitDistance(eye, { x: 6, y: 1.7, z: 6 }, van)).not.toBeNull();
    expect(cameraBoxHitDistance({ ...eye, y: 3 }, { x: 6, y: 3, z: 6 }, van)).toBeNull();
  });

  it('umožní odejít z hrubé obálky stánku, ale nenechá kameru uvnitř ani za překážkou', () => {
    const stall = box(0, 0, 4, 4, 0, 3);
    const inside = { x: 0, y: 1, z: 0 }, outside = { x: 0, y: 1, z: 6 };
    expect(cameraBoxClearFraction(inside, outside, stall)).toBe(1);
    expect(cameraBoxClearFraction(inside, { x: 0.5, y: 1, z: 0.5 }, stall)).toBe(0);
    expect(cameraBoxClearFraction(outside, { x: 0, y: 1, z: -6 }, stall)).toBeLessThan(1);
  });
});

it('Collision.rayDistance3d vyhodnotí výšku přímo v místě stěny', () => {
  const terrain = { bbox: { minX: 0, maxX: 64, minZ: 0, maxZ: 64 }, heightAt: () => 0 };
  const bridges = { walls: [], parapets: [], navigationWalls: [] };
  const collision = new Collision(terrain as never, bridges as never);
  collision.addSegs('low-wall', [{ ax: 0, az: 3, bx: 2, bz: 3, base: 0, top: 1.2, id: -1 }]);
  expect(collision.rayDistance3d(1, 0.7, 0, 1, 1.1, 6)).toBeCloseTo(3.0067, 3);
  expect(collision.rayDistance3d(1, 1.7, 0, 1, 1.7, 6)).toBeNull();
  expect(collision.rayDistance3d(1, 2, 0, 1, 2, 6)).toBeNull();
  collision.addSegs('diagonal-cell-boundary', [{ ax: 24, az: 40, bx: 40, bz: 24, base: 0, top: 2, id: -2 }]);
  expect(collision.rayDistance3d(0, 1, 0, 60, 1, 60)).toBeCloseTo(Math.hypot(32, 32), 5);
});
