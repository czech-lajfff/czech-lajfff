// Půdorys a skrytí OSM v obou detailech hlídá sdílený towers.test.ts.
import { expect, it } from 'vitest';
import type { Mesh } from 'three';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';
import { pointInRing } from '../../src/core/util';

it('Jubilejní synagoga: kolize nechá chodník i boční dvůr volné, LOD ubírá ornamenty', () => {
  const counts = [0, 1, 2].map(lod => {
    const k = new TowerKit();
    k.lod = lod;
    TOWER_MODELS.jubileeSynagogue(k);
    const inside = (x: number, z: number) => k.walls.some(w => pointInRing(x, z, w.p));
    expect(inside(0, 21)).toBe(true);
    expect(inside(0, 23)).toBe(false);
    expect(inside(9, 0)).toBe(false);
    return k.group.children.reduce((sum, obj) => {
      const g = (obj as Mesh).geometry;
      return sum + (g.index?.count ?? g.attributes.position.count) / 3;
    }, 0);
  });
  console.log('Synagoga, trojúhelníky LOD0/1/2:', counts.join(' / '));
  expect(counts[0]).toBeLessThan(6000);
  expect(counts[1]).toBeLessThan(counts[0]);
  expect(counts[2]).toBeLessThan(counts[1] / 2);
});
