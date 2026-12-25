import { describe, expect, it } from 'vitest';
import type { AreaRec, TerrainData } from '../../src/data/types';
import { groundWaterSampler, isWetBank, WET_BANK_HEIGHT } from '../../src/world/groundWater';

const terrain: TerrainData = {
  x0: 0, z0: 0, cell: 10, nx: 5, nz: 5, waterLevelAsl: 180,
  heights: new Float32Array(25).fill(4),
};
const riverArea: AreaRec = { id: 1, k: 'water', p: new Float32Array([0, 0, 20, 0, 20, 12, 0, 12]) };
const pond: AreaRec = {
  id: 2, k: 'water', p: new Float32Array([24, 0, 36, 0, 36, 12, 24, 12]),
  holes: [new Float32Array([28, 4, 32, 4, 32, 8, 28, 8])],
};

describe('hladina pod texturou břehu', () => {
  it('použije kótu jednotlivých úseků Vltavy a vlastní hladinu rybníka', () => {
    const sampler = groundWaterSampler([riverArea, pond], terrain,
      { minX: 0, minZ: 0, maxX: 40, maxZ: 20 }, {
        datum: 180, bbox: { minX: 0, minZ: 0, maxX: 40, maxZ: 20 }, cell: 4,
        pools: [
          { id: 'horni', name: 'Horní zdrž', level: 2, asl: 182, dem: null, seeds: [[4, 4]] },
          { id: 'dolni', name: 'Dolní zdrž', level: -1, asl: 179, dem: null, seeds: [[16, 4]] },
        ],
        cuts: [{ name: 'plavební komora', kind: 'lock', ext: 0, p: [10, -4, 10, 14] }],
      });
    expect(sampler.waterLevelAt(4, 4)).toBe(2);
    expect(sampler.waterLevelAt(16, 4)).toBe(-1);
    expect(sampler.waterLevelAt(26, 6)).toBeCloseTo(4.25);
    expect(sampler.waterLevelAt(30, 6)).toBeUndefined();
    expect(sampler.waterLevelAt(45, 19)).toBeUndefined();
  });

  it('vymezuje tmavý mokrý proužek podle výšky nad skutečnou hladinou', () => {
    expect(isWetBank(0.01, 0)).toBe(true);
    expect(isWetBank(WET_BANK_HEIGHT, 0)).toBe(true);
    expect(isWetBank(WET_BANK_HEIGHT + 0.01, 0)).toBe(false);
    expect(isWetBank(-0.2, 0)).toBe(false);
    expect(isWetBank(-8.8, -9.45)).toBe(true);
  });
});
