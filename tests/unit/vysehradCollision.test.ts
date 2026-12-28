// Vyšehradská bazilika: opěráky na průčelí mají kolizi, před nimi a před hlavním portálem je volno.
import { describe, expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { TowerKit } from '../../src/world/towerModels';
import { vysehradChurch } from '../../src/world/vysehradChurch';
import { AXIS, FRONT, HZ, STEPS, TOWER_FRONT, TOWERS_Z } from '../../src/world/vysehradPlan';

describe('bazilika sv. Petra a Pavla', () => {
  const k = new TowerKit();
  vysehradChurch(k);
  const solid = (x: number, z: number) => k.walls.some((w) => pointInRing(x, z, w.p));

  it('chodec nezajde do opěráků průčelí', () => {
    const [, out] = STEPS[0];
    for (const z of TOWERS_Z) for (const e of [-1, 1]) {
      expect(solid(TOWER_FRONT - out + 0.05, z + e * (HZ - 0.62))).toBe(true);
      expect(solid(TOWER_FRONT - out - 0.3, z + e * (HZ - 0.62))).toBe(false);
    }
  });

  it('před hlavním portálem je volno', () => {
    expect(solid(FRONT - 0.5, AXIS)).toBe(false);
  });
});
