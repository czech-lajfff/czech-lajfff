import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Box3, Mesh, MeshStandardMaterial } from 'three';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TOWER_MODELS, TowerKit } from '../../src/world/towerModels';
import { exhibitionViewRange, vaultProfile } from '../../src/world/exhibitionModels';

describe('památky Jubilejní výstavy', () => {
  it('dosah výstavních památek roste z údolí k vyhlídkám, v letu je omezený', () => {
    expect(exhibitionViewRange('industrialPalace', 12)).toBe(1700);
    expect(exhibitionViewRange('hanauPavilion', 12)).toBe(750);
    expect(exhibitionViewRange('hanauPavilion', 47)).toBe(1375);
    expect(exhibitionViewRange('industrialPalace', 70)).toBe(4000);
    expect(exhibitionViewRange('industrialPalace', 600)).toBe(4000);
    expect(exhibitionViewRange('orloj', 0)).toBe(Infinity);
  });

  it('klenba má přesné paty a vrchol, zůstává symetrická i v dálce', () => {
    for (const n of [6, 10, 16]) {
      const row = vaultProfile(10, 4, 13, 9, n);
      expect(row[0]).toEqual([6, 13]);
      expect(row[n]).toEqual([14, 13]);
      expect(row[n / 2]).toEqual([10, 22]);
      for (let i = 1; i < row.length; i++) {
        expect(row[i][0]).toBeGreaterThan(row[i - 1][0]);
        expect(row[i][1]).toBeCloseTo(row[n - i][1], 10);
        expect(row[i][0] + row[n - i][0]).toBeCloseTo(20, 10);
      }
    }
  });

  it('schová přesně nahrazené OSM části v dlaždicích i LOD, ne okolní budovy', () => {
    const read = (file: string) => readFileSync(new URL(`../../public/data/world/${file}.bin`, import.meta.url));
    const lod = decodeLod(read('lod')).tiles.flatMap(t => t.buildings);
    for (const [key, file, count, neighbour] of [
      ['industrialPalace', 't_1_-5', 21, 9113423], ['hanauPavilion', 't_-2_-2', 1, undefined],
    ] as const) {
      const site = TOWERS.find(t => t.key === key)!;
      expect(new Set(site.ids).size, key).toBe(count);
      const tile = decodeTile(read(file)).buildings;
      for (const id of site.ids) {
        const parts = tile.filter(b => b.id === id);
        expect(parts.length, String(id)).toBeGreaterThan(0);
        expect(parts.every(isHiddenBuilding), String(id)).toBe(true);
      }
      const blocks = lod.filter(b => site.ids.includes(b.id));
      expect(blocks.length, key).toBeGreaterThan(0);
      expect(blocks.every(isHiddenBuilding), key).toBe(true);
      if (neighbour) expect(isHiddenBuilding(tile.find(b => b.id === neighbour)!)).toBe(false);
    }
  });

  it('tři úrovně zachovávají obálku i jednu dávku a mají klesající rozpočet', () => {
    for (const [key, height, budgets] of [
      ['industrialPalace', 51, [6500, 2800, 1200]], ['hanauPavilion', 21.215, [2700, 1500, 650]],
    ] as const) {
      const boxes: Box3[] = [];
      const walls: TowerKit['walls'][] = [];
      let prev = Infinity;
      for (let lod = 0; lod < 3; lod++) {
        const k = new TowerKit();
        k.lod = lod;
        TOWER_MODELS[key](k);
        let tris = 0;
        k.group.traverse(o => {
          if (!(o instanceof Mesh)) return;
          const material = o.material as MeshStandardMaterial;
          expect(material.metalness).toBe(0);
          expect(material.transparent).toBe(false);
          tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
        });
        expect(tris, `${key} LOD${lod}`).toBeLessThanOrEqual(budgets[lod]);
        expect(tris).toBeLessThan(prev);
        prev = tris;
        walls.push(k.walls);
        expect(k.walls.length).toBeGreaterThan(0);
        expect(k.walls).toEqual(walls[0]);
        const box = new Box3().setFromObject(k.group);
        boxes.push(box);
        expect(box.max.y).toBeCloseTo(height);
        expect(Math.abs(box.min.x - boxes[0].min.x)).toBeLessThan(0.9);
        expect(Math.abs(box.max.x - boxes[0].max.x)).toBeLessThan(0.9);
      }
    }
  });
});
