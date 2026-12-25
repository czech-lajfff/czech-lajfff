import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';

describe('Staronová synagoga', () => {
  it('zachová siluetu štítů a kolizní obrys ve třech úrovních detailu', () => {
    const lods = [0, 1, 2].map((lod) => {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS.staronovaSynagogue(k);
      const box = new THREE.Box3().setFromObject(k.group);
      const tris = k.group.children.reduce((sum, o) => {
        const g = (o as THREE.Mesh).geometry, m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        expect(m.metalness).toBe(0);
        return sum + (g.index?.count ?? g.attributes.position.count) / 3;
      }, 0);
      return { tris, top: box.max.y, walls: k.walls };
    });
    expect(lods[0].tris).toBeLessThanOrEqual(2000);
    expect(lods[1].tris).toBeLessThan(lods[0].tris);
    expect(lods[2].tris).toBeLessThan(lods[1].tris);
    expect(lods[0].top).toBeCloseTo(19.59);
    for (const l of lods.slice(1)) {
      expect(l.top).toBe(lods[0].top);
      expect(l.walls).toEqual(lods[0].walls);
    }
  });
});
