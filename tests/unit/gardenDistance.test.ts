import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { gardenCrowns } from '../../src/world/castle/gardenDistance';
import { pointInRing } from '../../src/core/util';
import { plantTile } from '../../src/world/planting';

it('koruny jižních zahrad zůstanou v pevném osázení mimo cesty na obou dlaždicích', () => {
  let total = 0;
  for (const tx of [-4, -3]) {
    const t = decodeTile(readFileSync(new URL('../../public/data/world/' + tileFile(tx, -1), import.meta.url)));
    const trees = plantTile(t, 500, () => 55, () => false)!;
    const planted = gardenCrowns.filter(([x, z]) => {
      for (let i = 0; i < trees.fixed; i++) {
        if (trees.matrices[i * 16 + 12] === Math.fround(x) && trees.matrices[i * 16 + 14] === Math.fround(z)) return true;
      }
      return false;
    });
    expect(planted.length).toBeGreaterThan(0);
    total += planted.length;
    for (const a of t.areas) if (a.k === 'vineyard') {
      expect(planted.some(([x, z]) => pointInRing(x, z, a.p))).toBe(false);
    }
    for (const [x, z] of planted) for (const r of t.roads) {
      if (r.tunnel || r.bridge) continue;
      const p = r.p;
      for (let i = 2; i < p.length; i += 2) {
        const a = x - p[i - 2], b = z - p[i - 1], dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1];
        const f = Math.max(0, Math.min(1, (a * dx + b * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(a - dx * f, b - dz * f) < r.w / 2 + 0.3) throw new Error('Kmen na cestě ' + r.id);
      }
    }
  }
  expect(total).toBeGreaterThanOrEqual(60);
  expect(total).toBeLessThanOrEqual(85);
});
