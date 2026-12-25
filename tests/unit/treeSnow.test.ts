import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/core/util';
import { ATLAS_CELL, ATLAS_CUT, atlasMips, drawAtlas } from '../../src/world/treeAtlas';
import { branchSnowShade, WOOD_SHADE_MAX, WOOD_SNOW_FULL } from '../../src/world/treeSnow';

describe('sníh na holých větvích', () => {
  it('jen uprostřed horního líce vybraných silnějších úseků', () => {
    expect(branchSnowShade(0.54, 2, 0.6, 0.5, 1, 0.5)).toBe(WOOD_SNOW_FULL);
    for (const [s, depth, rise, up, r, t] of [
      [0.42, 2, 0.6, 0.5, 1, 0.5], [0.54, 1, 0.6, 0.5, 1, 0.5], [0.54, 2, 0.9, 0.5, 1, 0.5],
      [0.54, 2, 0.6, -0.5, 1, 0.5], [0.54, 2, 0.6, 1.1, 1, 0.5], [0.54, 2, 0.6, 0.5, 1, 0.95],
    ]) expect(branchSnowShade(s, depth, rise, up, r, t)).toBe(s);
  });

  it('varianty úseků jsou opakovatelné a omezené', () => {
    const run = (seed: number) => {
      const rnd = mulberry32(seed);
      return Array.from({ length: 64 }, () => branchSnowShade(0.4 + rnd() * 0.2, 2, 0.6, 0.5, 1, 0.5));
    };
    const a = run(208);
    expect(a).toEqual(run(208));
    expect(a).not.toEqual(run(176));
    expect(a.every((s) => s <= WOOD_SNOW_FULL && s >= 0.4)).toBe(true);
    expect(a.some((s) => s <= WOOD_SHADE_MAX)).toBe(true);
    expect(a.some((s) => s === WOOD_SNOW_FULL)).toBe(true);
  });

  it('mipy nemění tmavou kostru v souvislý sníh', () => {
    const levels = atlasMips(drawAtlas());
    for (const { data, width } of levels.slice(0, 5)) {
      let wood = 0, snow = 0;
      const half = width / 2;
      for (let y = 0; y < half; y++) for (let x = half; x < width; x++) {
        const i = (y * width + x) * 2;
        if (data[i + 1] <= ATLAS_CUT * 255) continue;
        wood++;
        if (data[i] > WOOD_SHADE_MAX * 255) snow++;
      }
      if (width === ATLAS_CELL * 2) expect(snow).toBeGreaterThan(0);
      expect(snow / wood).toBeLessThan(0.16);
    }
  });
});
