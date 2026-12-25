// Dům U Kamenného zvonu (Staroměstské náměstí 605/13): střecha z OSM (20–32 m) nesmí být další patra s okny.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { STONE_BELL } from '../../src/world/stoneBell';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';

const site = TOWERS.find((t) => t.key === 'stoneBell')!;

describe('dům U Kamenného zvonu', () => {
  it('nahrazuje věžovou část domu, dvorní křídlo a sousedé zůstávají', () => {
    const tile = decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(0, -1)}`, import.meta.url)));
    const parts = tile.buildings.filter((b) => b.name === 'U Kamenného zvonu');
    expect(parts.filter(isHiddenBuilding).map((b) => b.id).sort()).toEqual([462411200, 462411201]);
    expect(parts.filter((b) => !isHiddenBuilding(b)).map((b) => b.id)).toEqual([10437481]);
    // rámec modelu sedí na obrysu z OSM
    const p = parts.find((b) => b.id === 462411200)!.p, c = Math.cos(site.a), s = Math.sin(site.a);
    for (let i = 0; i < p.length; i += 2) {
      const dx = p[i] - site.c[0], dz = p[i + 1] - site.c[1], x = dx * c + dz * s, z = -dx * s + dz * c;
      expect(Math.min(...STONE_BELL.plan.map(([a, b]) => Math.hypot(a - x, b - z)))).toBeLessThan(0.15);
    }
  });
  it('výška podle OSM, dvě patra oken a rozpočet trojúhelníků', () => {
    for (const [lod, budget] of [1300, 420, 60].entries()) {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS.stoneBell(k);
      const box = new THREE.Box3();
      let tris = 0;
      k.group.updateMatrixWorld(true);
      k.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
        box.expandByObject(o, true);
      });
      expect(tris, `LOD ${lod}`).toBeLessThanOrEqual(budget);
      expect(box.max.y).toBeCloseTo(32, 1);
      expect(k.walls).toHaveLength(1);
    }
  });
});
