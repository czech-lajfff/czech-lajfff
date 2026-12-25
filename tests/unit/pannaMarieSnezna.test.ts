import { readFileSync } from 'node:fs';
import { Box3, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { decodeBase, decodeLod, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { TOWERS, isHiddenBuilding } from '../../src/world/landmarkRules';
import { pannaMarieSnezna, SNOW_CHURCH_HEIGHT } from '../../src/world/pannaMarieSnezna';
import { TowerKit } from '../../src/world/towerModels';

const site = TOWERS.find((t) => t.key === 'pannaMarieSnezna')!;
const read = (file: string) => readFileSync(new URL(`../../public/data/world/${file}`, import.meta.url));
const buildings = [0, 1].flatMap((z) => decodeTile(read(tileFile(0, z))).buildings);
const nearby = <T extends { p: ArrayLike<number> }>(b: T) => Math.hypot(b.p[0] - site.c[0], b.p[1] - site.c[1]) < 45;

describe('Kostel Panny Marie Sněžné (#215)', () => {
  it('používá rámec mapovaného chóru a skrývá pouze dvě jeho tělesa', () => {
    const choir = buildings.find((b) => b.id === site.ref)!;
    const c = Math.cos(site.a), s = Math.sin(site.a), u = [], v = [];
    for (let i = 0; i < choir.p.length; i += 2) {
      const x = choir.p[i] - site.c[0], z = choir.p[i + 1] - site.c[1];
      u.push(x * c + z * s);
      v.push(-x * s + z * c);
    }
    for (const [coords, size] of [[u, site.w], [v, site.d]] as const) {
      expect(Math.min(...coords)).toBeCloseTo(-size / 2, 1);
      expect(Math.max(...coords)).toBeCloseTo(size / 2, 1);
    }
    expect(choir.h).toBe(45); // Výška OSM, zaměřený hřeben modelu je nižší.
    expect(buildings.find((b) => b.id === 421231844)?.h).toBe(SNOW_CHURCH_HEIGHT.finial);
    expect(buildings.filter(nearby).filter(isHiddenBuilding).map((b) => b.id).sort()).toEqual([421231844, 421231845]);

    for (const id of [38842, 378876449, 27909494, 5643916]) {
      const neighbor = buildings.find((b) => b.id === id);
      expect(neighbor, String(id)).toBeDefined();
      expect(isHiddenBuilding(neighbor!), String(id)).toBe(false);
    }

    const lod = decodeLod(read('lod.bin')).tiles.flatMap((t) => t.buildings).filter(nearby);
    expect(lod.filter(isHiddenBuilding).map((b) => b.id)).toEqual([421231845]);
    expect(isHiddenBuilding({ ...choir, p: [1500, 500, 1510, 500, 1510, 510] })).toBe(false);
  });

  it('LOD zachovává hřeben a sanktusník, kolize končí západním čelem', () => {
    const tris = [2400, 850, 500].map((limit, lod) => {
      const k = new TowerKit();
      k.lod = lod;
      pannaMarieSnezna(k);
      const box = new Box3().setFromObject(k.group);
      expect(box.max.y).toBeCloseTo(52);
      // Předsíň s kruchtou obaluje část OSM 378876449 (líc x = −26,7), římsa střechy přesahuje.
      expect(box.min.x).toBeGreaterThan(-27.3);
      expect(box.min.x).toBeLessThan(-26.8);
      expect(box.max.x).toBeLessThan(20.3);
      expect(Math.max(...k.walls.map(({ top }) => top))).toBe(SNOW_CHURCH_HEIGHT.eave);
      for (const { p } of k.walls) {
        expect(Math.min(...p.filter((_, i) => i % 2 === 0))).toBeGreaterThanOrEqual(-19);
      }
      let n = 0;
      for (const mesh of k.group.children as Mesh[]) {
        const { geometry: g, material } = mesh;
        const m = material as MeshStandardMaterial;
        expect(m.metalness).toBe(0);
        expect(m.transparent).toBe(false);
        n += (g.index?.count ?? g.attributes.position.count) / 3;
      }
      expect(n).toBeLessThanOrEqual(limit);
      return n;
    });
    console.log('Panna Maria Sněžná, trojúhelníky LOD0/1/2:', tris.join(' / '));
    expect(tris[0]).toBeGreaterThan(tris[1]);
    expect(tris[1]).toBeGreaterThan(tris[2]);
  });

  it('nechá konec průchodu v západním portálu volný a zastaví hráče u dveří', () => {
    const c = Math.cos(site.a), s = Math.sin(site.a);
    const end = decodeBase(read('base.bin')).passages
      .map(({ p }) => [p[p.length - 2] - site.c[0], p[p.length - 1] - site.c[1]])
      .map(([dx, dz]) => [dx * c + dz * s, -dx * s + dz * c])
      .find(([x, z]) => Math.abs(x + 18.74) < 0.1 && Math.abs(z) < 0.1);
    expect(end).toBeDefined();
    const [x, z] = end!;
    const k = new TowerKit();
    pannaMarieSnezna(k);
    const inside = (u: number) => k.walls.some(({ p }) => pointInRing(u, z, p));
    expect(inside(x)).toBe(false);
    expect(inside(x + 0.7)).toBe(true);
  });
});
