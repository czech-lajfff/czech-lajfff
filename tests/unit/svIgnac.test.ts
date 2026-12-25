import { readFileSync } from 'node:fs';
import { Box3, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { pointInRing } from '../../src/core/util';
import { IGNAC_HEIGHTS, svIgnac } from '../../src/world/svIgnac';
import { TowerKit } from '../../src/world/towerModels';

const site = TOWERS.find((t) => t.key === 'svIgnac')!;
const read = (file: string) => readFileSync(new URL(`../../public/data/world/${file}`, import.meta.url));

describe('kostel sv. Ignáce místo obrysu OSM', () => {
  it('nahrazuje pouze obrys kostela v dlaždici a LOD, ne samostatné části koleje', () => {
    const ids = [27113302, 521831109, 521834986, 521841534, 218106479];
    const tiles = [-1, 0].flatMap((x) => decodeTile(read(`t_${x}_2.bin`)).buildings);
    const lod = decodeLod(read('lod.bin')).tiles.flatMap((t) => t.buildings);
    const isInBlock = (b: (typeof tiles)[number]) =>
      Math.abs(b.p[0] - site.c[0]) < 100 && Math.abs(b.p[1] - site.c[1]) < 150;
    expect(tiles.filter((b) => ids.includes(b.id)).map((b) => b.id)).toHaveLength(ids.length);
    for (const buildings of [tiles, lod]) {
      expect(buildings.filter((b) => isInBlock(b) && isHiddenBuilding(b)).map((b) => b.id)).toEqual([27113302]);
    }
    const church = tiles.find((b) => b.id === site.ref)!;
    const c = Math.cos(site.a), s = Math.sin(site.a);
    const [xs, zs]: [number[], number[]] = [[], []];
    for (let i = 0; i < church.p.length; i += 2) {
      const dx = church.p[i] - site.c[0], dz = church.p[i + 1] - site.c[1];
      xs.push(dx * c + dz * s); zs.push(-dx * s + dz * c);
    }
    for (const [coords, size] of [[xs, site.w], [zs, site.d]] as const) {
      expect(Math.min(...coords)).toBeCloseTo(-size / 2, 0);
      expect(Math.max(...coords)).toBeCloseTo(size / 2, 0);
    }
  });

  it('všechny LOD drží výšku věže a hřebene při klesajícím počtu trojúhelníků', () => {
    let last = 2954;
    const { tower, ridge, eaves } = IGNAC_HEIGHTS;
    expect(tower - ridge).toBe(10);
    for (const lod of [0, 1, 2]) {
      const kit = new TowerKit();
      kit.lod = lod;
      svIgnac(kit);
      const bounds = new Box3().setFromObject(kit.group);
      expect(bounds.max.y).toBeCloseTo(tower, 4);
      expect(bounds.min.y).toBeCloseTo(-kit.under, 4);
      expect(kit.walls.some(({ p, top }) => pointInRing(0, -5, p) && top === eaves)).toBe(true);
      expect(kit.walls.some(({ p, top }) => pointInRing(26.75, -14.2, p) && top === IGNAC_HEIGHTS.belfry)).toBe(true);
      let tris = 0;
      kit.group.traverse((o) => {
        if (o instanceof Mesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      });
      console.log(`Sv. Ignác LOD${lod}: ${tris} trojúhelníků`);
      expect(tris).toBeLessThan(last);
      last = tris;
    }
  });

  it('předsíň není plný kolizní blok: tři vstupy mezi čtyřmi pilíři', () => {
    const kit = new TowerKit();
    svIgnac(kit);
    for (const z of [-8.7, -4.7, -0.7]) {
      expect(kit.walls.some(({ p }) => pointInRing(-30, z, p))).toBe(false);
      expect(kit.walls.some(({ p }) => pointInRing(-24, z, p))).toBe(true);
    }
    for (const z of [-10.2, -7.2, -2.2, 0.8]) {
      expect(kit.walls.some(({ p }) => pointInRing(-30, z, p))).toBe(true);
    }
  });
});
