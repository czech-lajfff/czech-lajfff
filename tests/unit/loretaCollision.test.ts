// Loreta: sloupky brány, sokly soch a sloupy portálu před průčelím mají kolizi, průchod ke vchodu zůstává volný.
import { describe, expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { loreta } from '../../src/world/loretaModel';
import { FENCE, WEST } from '../../src/world/loretaPlan';
import { TowerKit } from '../../src/world/towerModels';

describe('Loreta', () => {
  const k = new TowerKit();
  loreta(k);
  const solid = (x: number, z: number) => k.walls.some((w) => pointInRing(WEST.axis + x, z, w.p));

  it('chodec nezajde do sloupků brány, soklů ani sloupů portálu', () => {
    for (const e of [-1, 1]) {
      expect(solid(e * FENCE.gate, FENCE.z + 0.2)).toBe(true);
      expect(solid(e * 5.4, 3.5)).toBe(true);
      expect(solid(e * 1.65, 3.5)).toBe(true);
    }
  });

  it('cesta branou ke vchodu je volná', () => {
    for (let z = 3; z <= FENCE.z + 1; z += 0.25) expect(solid(0, z), `z ${z}`).toBe(false);
  });
});
