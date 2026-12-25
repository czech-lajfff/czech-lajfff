import { describe, expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { hitsStrossPaving, STROSS_GRID, STROSS_PAVING, strossGridTransform } from '../../src/world/strossPaving';

describe('Dlažba před kostelem na Strossmayerově náměstí', () => {
  it('maska zahrnuje pěší předpolí, ne kostel, kolej, vozovku nebo záhon', () => {
    const ring = STROSS_PAVING.flat();
    expect(pointInRing(940, -1248, ring)).toBe(true);
    // Kostel, tramvajová osa, příjezdová ulice, záhon a plocha uvnitř obálky, ale před schody.
    for (const [x, z] of [[968, -1254], [936.25, -1262.25], [936.25, -1241.75], [958.25, -1245.25], [949, -1254]]) {
      expect(pointInRing(x, z, ring)).toBe(false);
    }
  });

  it('vybere výřezy po obou stranách švu a přeskočí vzdálenou plochu', () => {
    expect(hitsStrossPaving({ minX: 908, maxX: 940, minZ: -1280, maxZ: -1248 })).toBe(true);
    expect(hitsStrossPaving({ minX: 940, maxX: 972, minZ: -1280, maxZ: -1248 })).toBe(true);
    expect(hitsStrossPaving({ minX: 908, maxX: 940, minZ: -1320, maxZ: -1288 })).toBe(false);
  });

  it('stejná křížení pásků vycházejí na stejných světových místech přes šev i při změně měřítka', () => {
    function worldAt(u: number, v: number, x: number, z: number, sx: number, sz: number) {
      const [a, b, c, d, e, f] = strossGridTransform(x, z, sx, sz);
      return [(a * u + c * v + e) / sx + x, (b * u + d * v + f) / sz + z];
    }
    const p = STROSS_GRID.step;
    for (const u of [-p, p]) {
      const [x, z] = worldAt(u, p, 908, -1280, 2, 2);
      expect(x < 940).toBe(u < 0);
      for (const [minX, minZ, sx, sz] of [[940, -1280, 2, 2], [-5813.7, -5283.2, 0.35, 0.37]]) {
        const [otherX, otherZ] = worldAt(u, p, minX, minZ, sx, sz);
        expect(otherX).toBeCloseTo(x, 9);
        expect(otherZ).toBeCloseTo(z, 9);
      }
    }
  });
});
