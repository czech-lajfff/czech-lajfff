import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';

const site = TOWERS.find((t) => t.key === 'mikulasOldTown')!;
const file = new URL(`../../public/data/world/${tileFile(-1, -1)}`, import.meta.url);

describe('staroměstský sv. Mikuláš', () => {
  it('nahrazuje jen obrys a šest částí kostela, ne ohraničující domy', () => {
    const buildings = decodeTile(readFileSync(file)).buildings;
    const named = buildings.filter((b) => b.name === 'svatý Mikuláš'
      && Math.hypot(b.p[0] - site.c[0], b.p[1] - site.c[1]) < 30);
    expect(named.map((b) => b.id)).toEqual([27859115, 462411202, 462411203, 462411204, 462411205, 462411206, 462411207]);
    expect(named.every(isHiddenBuilding)).toBe(true);
    for (const id of [27859121, 27859069, 34113021]) {
      const neighbour = buildings.find((b) => b.id === id);
      expect(neighbour).toBeDefined();
      expect(isHiddenBuilding(neighbour!)).toBe(false);
    }
    expect(isHiddenBuilding({ id: 27859115, p: [-1312, -53], h: 18 })).toBe(false);
  });

  it('všechny LOD drží tři vrcholy, půdorys a klesající rozpočet', () => {
    for (const [lod, budget] of [3000, 2000, 850].entries()) {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS.mikulasOldTown(k);
      const peaks = [-Infinity, -Infinity, -Infinity];
      const bounds = new THREE.Box3();
      let tris = 0;
      k.group.traverse((m) => {
        if (!(m instanceof THREE.Mesh)) return;
        const p = m.geometry.getAttribute('position');
        tris += (m.geometry.index?.count ?? p.count) / 3;
        const pt = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) {
          pt.fromBufferAttribute(p, i);
          bounds.expandByPoint(pt);
          const j = pt.x < -10 ? 0 : pt.x > 5.5 ? 2 : 1;
          peaks[j] = Math.max(peaks[j], pt.y);
        }
      });
      expect(peaks).toEqual([47.5, 46.5, 47.5]);
      expect(tris, `LOD ${lod}`).toBeLessThanOrEqual(budget);
      expect(Math.abs(bounds.max.x - bounds.min.x - site.w)).toBeLessThan(0.1);
      expect(bounds.max.z).toBeLessThanOrEqual(site.d / 2 + 1.4);
      expect(k.walls).toHaveLength(1);
      expect(Math.min(...k.walls[0].p.filter((_, i) => i % 2))).toBeCloseTo(-site.d / 2);
    }
  });
});
