import { describe, expect, it } from 'vitest';
import { fitSmichovQuayTerrain, smichovQuayProfile, smichovWallSlices, SMICHOV_QUAY_WIDTH } from '../../src/world/smichovQuayProfile';
import type { TerrainData } from '../../src/data/types';

describe('příčný profil Hořejšího nábřeží', () => {
  it('odděluje dolní dlažbu a horní obrubu v zaměřeném úseku', () => {
    const profile = smichovQuayProfile(1992, SMICHOV_QUAY_WIDTH)!;
    expect(profile.front).toBeGreaterThanOrEqual(SMICHOV_QUAY_WIDTH);
    expect(profile.back).toBeGreaterThan(profile.front);
    expect(profile.outer).toBeLessThan(profile.inner);
    expect(profile.crown - profile.inner).toBeCloseTo(3.63);
    expect(smichovQuayProfile(1992, 13)).toBeUndefined();
    expect(smichovQuayProfile(2150, SMICHOV_QUAY_WIDTH)).toBeUndefined();
  });

  it('nezúží rampu ani podestu schodů a v přístupu nevkládá ostění', () => {
    for (const z of [1851, 1880, 1924, 2058, 2065]) {
      expect(smichovQuayProfile(z, SMICHOV_QUAY_WIDTH)?.front ?? SMICHOV_QUAY_WIDTH).toBe(SMICHOV_QUAY_WIDTH);
    }
    const access = smichovWallSlices(1975, 1965, true);
    expect(access).toEqual([{ l: 0, r: 1, recess: undefined }]);
    const wall = smichovWallSlices(1975, 1965, false);
    expect(wall.filter(s => s.recess)).toHaveLength(4);
    expect(wall.filter(s => s.recess?.jambLeft || s.recess?.jambRight)).toHaveLength(2);
  });

  it('sníží mřížku pod dlažbou a ponechá dno i vnitrozemí', () => {
    const d: TerrainData = {
      x0: -760, z0: 1980, nx: 8, nz: 4, cell: 10, waterLevelAsl: 185.1,
      heights: Float32Array.from(Array.from({ length: 4 }, () => [6.8, 6.7, 6.2, 5.2, 4, 3.2, -0.5, -0.5]).flat()),
    };
    fitSmichovQuayTerrain(d);
    expect(d.heights[3]).toBeLessThan(3.55);
    expect(d.heights[0]).toBeCloseTo(6.8);
    expect(d.heights[6]).toBe(-0.5);
  });
});
