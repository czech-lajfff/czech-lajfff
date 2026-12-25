import { readFileSync } from 'node:fs';
import { Box3, type BufferGeometry, type Mesh, type MeshStandardMaterial } from 'three';
import { expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit } from '../../src/world/towerModels';
import { svProkop } from '../../src/world/svProkop';

const site = TOWERS.find((t) => t.key === 'svProkop')!;
const file = (name: string) => readFileSync(new URL(`../../public/data/world/${name}`, import.meta.url));

it('nahrazuje pouze obrys kostela sv. Prokopa a jeho tři části, i v LOD', () => {
  const ids = [27895500, 456737335, 456737336, 456737337];
  const { buildings } = decodeTile(file('t_4_0.bin'));
  const [x, z] = site.c;
  const near = buildings.filter((b) => Math.hypot(b.p[0] - x, b.p[1] - z) < 75);
  expect(near.filter(isHiddenBuilding).map((b) => b.id)).toEqual(ids);
  expect(near.some((b) => b.id === 30156298 && !isHiddenBuilding(b))).toBe(true); // gymnázium
  expect(near.some((b) => b.id === 30156162 && !isHiddenBuilding(b))).toBe(true); // činžovní blok
  const lod = decodeLod(file('lod.bin')).tiles.flatMap((t) => t.buildings).filter((b) => ids.includes(b.id));
  expect(lod.map((b) => b.id).sort((a, b) => a - b)).toEqual(ids.slice(0, 3));
  expect(lod.every(isHiddenBuilding)).toBe(true);
});

it('rámec drží západní věž OSM a všechny LOD zachovávají hrot v 73 m', () => {
  const parts = decodeTile(file('t_4_0.bin')).buildings;
  const osmTower = parts.find((b) => b.id === 456737335)!;
  const cs = Math.cos(site.a), sn = Math.sin(site.a);
  const local = Array.from({ length: osmTower.p.length / 2 }, (_, i) => {
    const [x, z] = [osmTower.p[i * 2] - site.c[0], osmTower.p[i * 2 + 1] - site.c[1]];
    return [x * cs + z * sn, -x * sn + z * cs];
  });
  const u = local.map((p) => p[0]), v = local.map((p) => p[1]);
  const center = (a: number[]) => (Math.min(...a) + Math.max(...a)) / 2;
  const tris = [0, 1, 2].map((lod) => {
    const k = new TowerKit();
    k.lod = lod;
    svProkop(k);
    let count = 0;
    const bounds = new Box3().setFromObject(k.group);
    expect(bounds.max.y).toBeCloseTo(73);
    const tips: Box3[] = [];
    for (const m of k.group.children as Mesh<BufferGeometry, MeshStandardMaterial>[]) {
      expect(m.material.metalness).toBe(0);
      const box = new Box3().setFromObject(m);
      if (box.max.y > 72.9) tips.push(box);
      count += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
    }
    expect(tips).toHaveLength(1);
    expect((tips[0].min.x + tips[0].max.x) / 2).toBeCloseTo(center(u), 1);
    expect((tips[0].min.z + tips[0].max.z) / 2).toBeCloseTo(center(v), 1);
    if (!lod) {
      const shaft = k.walls.find((w) => w.top > 40)!;
      expect(shaft.p[0]).toBeCloseTo(Math.min(...u), 1);
      expect(shaft.p[2]).toBeCloseTo(Math.max(...u), 1);
      expect(shaft.p[1]).toBeCloseTo(Math.min(...v), 1);
      expect(shaft.p[5]).toBeCloseTo(Math.max(...v), 1);
    }
    return count;
  });
  console.log('Sv. Prokop: trojúhelníky LOD 0/1/2', tris.join(' / '));
  expect(tris[0]).toBeLessThanOrEqual(3000);
  expect(tris[1]).toBeLessThan(tris[0] / 2);
  expect(tris[2]).toBeLessThan(tris[1] / 2);
});
