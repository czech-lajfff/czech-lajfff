// Mariánský sloup: falešný domek z OSM zmizel z dlaždice i kolize, místo něj stojí jeden levný model.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { marketLayout } from '../../src/city/ultra/marketLayout';
import { toLocal } from '../../src/geo/proj';
import { COLUMN } from '../../src/world/marianColumn';
import { awayFromColumn, inHusMonument, isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';

const site = TOWERS.find((t) => t.key === 'marianColumn')!;
const data = (f: string) => readFileSync(new URL(`../../public/data/world/${f}`, import.meta.url));

describe('Mariánský sloup', () => {
  it('nahrazuje domek i všechny části sloupu v dlaždici, v LOD nezůstává nic', () => {
    const near = decodeTile(data(tileFile(0, 0))).buildings.filter((b) => Math.hypot(b.p[0] - site.c[0], b.p[1] - site.c[1]) < 12);
    expect(near.map((b) => b.id).sort()).toEqual([815041620, 815041621, 815041622, 815041625]);
    expect(near.filter((b) => !isHiddenBuilding(b))).toEqual([]);
    const lod = decodeLod(data('lod.bin')).tiles.flatMap((t) => t.buildings).filter((b) => Math.hypot(b.p[0] - site.c[0], b.p[1] - site.c[1]) < 12);
    expect(lod.filter((b) => !isHiddenBuilding(b))).toEqual([]);
  });
  it('stánky trhu se odsunou od stupňů, vzdálené zůstanou', () => {
    const [x, z] = awayFromColumn(3.1, 19.9, 2.35);
    expect(Math.hypot(x - site.c[0], z - site.c[1])).toBeGreaterThan(site.d / 2 + 2.3);
    expect(awayFromColumn(20, 40, 2.35)).toEqual([20, 40]);
  });
  it('stánky trhu Ultra ani běžného trhu nezasahují do stupňů sloupu', () => {
    // stejné rozmístění jako v Landmarks.ts
    const [cx, cz] = toLocal(50.08752, 14.42112), plain = [];
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2, r = 26 + (i % 2) * 6, [x, z] = awayFromColumn(cx + Math.cos(a) * r, cz + Math.sin(a) * r * 0.8, 2.75);
      if (!inHusMonument(x, z, 3)) plain.push({ x, y: 0, z, heading: Math.atan2(cx - x, cz - z), length: 2.5, width: 3.6, bottom: 0, top: 3.3 });
    }
    const c = Math.cos(site.a), s = Math.sin(site.a);
    for (const h of [...plain, ...marketLayout({ x: cx, z: cz }, plain, () => 0)]) {
      let gap = Infinity;
      for (let u = -0.5; u <= 0.5; u += 0.05) for (let v = -0.5; v <= 0.5; v += 0.05) {
        const lx = u * h.width, lz = v * h.length, x = h.x + lx * Math.cos(h.heading) + lz * Math.sin(h.heading) - site.c[0], z = h.z - lx * Math.sin(h.heading) + lz * Math.cos(h.heading) - site.c[1];
        gap = Math.min(gap, Math.max(Math.abs(x * c + z * s) - site.w / 2, Math.abs(-x * s + z * c) - site.d / 2));
      }
      expect(gap, `stánek ${h.x.toFixed(1)} ${h.z.toFixed(1)}`).toBeGreaterThan(0.4);
    }
  });
  it('výška necelých 16 m, nejvýš 1 500 trojúhelníků a kolize podle podstavce', () => {
    for (const [lod, budget] of [1500, 720, 300].entries()) {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS.marianColumn(k);
      const box = new THREE.Box3();
      let tris = 0;
      k.group.updateMatrixWorld(true);
      k.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
        box.expandByObject(o, true);
      });
      expect(tris, `LOD ${lod}`).toBeLessThanOrEqual(budget);
      expect(box.max.y, `LOD ${lod}`).toBeGreaterThan(15.4);
      expect(box.max.y, `LOD ${lod}`).toBeLessThan(16);
      expect(k.walls).toHaveLength(2);
      expect(Math.max(...k.walls[0].p)).toBeCloseTo(COLUMN.side / 2);
    }
  });
});
