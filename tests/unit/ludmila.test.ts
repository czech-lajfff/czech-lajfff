import { expect, it } from 'vitest';
import { Box3, Mesh } from 'three';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';
import { TOWERS } from '../../src/world/landmarkRules';
import { FLOODLIT } from '../../src/data/floodlit';
import { zoneMask } from '../../src/world/floodlight';

it('sv. Ludmila: obě věže v siluetě měří 60,5 m, jejich paty mají kolizi a leží v nasvícené zóně', () => {
  const site = TOWERS.find((t) => t.key === 'ludmila')!;
  const counts = [0, 1, 2].map((lod) => {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS.ludmila(k);
    let tris = 0, pinnacles = 0;
    const tips: number[] = [];
    for (const mesh of k.group.children as Mesh[]) {
      const box = new Box3().setFromObject(mesh);
      if (Math.abs(box.max.y - 45.4) < 0.01 && box.min.y > 42) pinnacles++;
      if (box.max.y > 60.2) {
        expect(box.max.y).toBeCloseTo(60.5);
        tips.push((box.min.z + box.max.z) / 2);
      }
      tris += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3;
    }
    expect(pinnacles).toBe(8);
    expect(tips).toHaveLength(2);
    expect(Math.abs(tips[0] - tips[1])).toBeCloseTo(17.2);
    for (const z of tips) {
      expect(k.walls.some((w) => w.top === 40 && w.p[1] < z && w.p[5] > z)).toBe(true);
      const x = -24.9,
        c = Math.cos(site.a),
        s = Math.sin(site.a);
      expect(zoneMask(FLOODLIT, site.c[0] + x * c - z * s, site.c[1] + x * s + z * c)).toBe(1);
    }
    return tris;
  });
  console.log('sv. Ludmila: trojúhelníky LOD 0/1/2', counts.join(' / '));
  expect(counts[0]).toBeLessThanOrEqual(4964 + 4000);
  expect(counts[1]).toBeLessThan(counts[0] / 2);
  expect(counts[2]).toBeLessThan(counts[1]);
});
