import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FLOODLIT } from '../../src/data/floodlit';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';
import { zoneMask } from '../../src/world/floodlight';
import { DOME, FRONT, LANTERN, STREET, Y } from '../../src/world/krizovniciPlan';
import { TOWERS, isHiddenBuilding } from '../../src/world/landmarkRules';

describe('kostel sv. Františka z Assisi', () => {
  const site = TOWERS.find((t) => t.key === 'krizovnici')!;
  it('nad portálem vystupuje oblouková římsa s volným středem', () => {
    for (const lod of [0, 1]) {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS[site.key](k);
      const depth = (x: number, y: number) => {
        const ray = new THREE.Raycaster(new THREE.Vector3(x, y, FRONT + 2), new THREE.Vector3(0, 0, -1));
        return ray.intersectObject(k.group)[0].point.z - FRONT;
      };
      expect(depth(0, 6.46)).toBeGreaterThan(depth(0, 5.94) + 0.1);
      expect(depth(1.75, 5.94)).toBeGreaterThan(depth(0, 5.94) + 0.1);
    }
  });

  it('ponechá okolní klášter a leží v jeho stávající zóně nasvícení', () => {
    const p = [-509.8, 105.4];
    expect(isHiddenBuilding({ id: 420538054, p, h: 20 })).toBe(true);
    expect(isHiddenBuilding({ id: 74532, p, h: 20 })).toBe(false);
    const zone = FLOODLIT.filter((z) => z.name === 'Křižovnický klášter');
    const [x, z] = site.c;
    expect(zoneMask(zone, x, z)).toBe(1);
    expect(zoneMask(zone, x - Math.sin(site.a) * 17, z + Math.cos(site.a) * 17)).toBe(1);
  });

  it('stojí na dlažbě náměstí a římsa, tambur i lucerna sedí na výškách IPR 3D', () => {
    // IPR 3D, list Praha 7-1: hlavní římsa 23,0, atika 26,0, pata báně 36,4 a střecha lucerny 47,9 m nad herní nulou
    expect(site.datum).toBe(STREET);
    for (const [y, ipr] of [[Y.cornice, 23], [Y.attic, 26], [DOME.spring, 36.4], [LANTERN.eave, 47.9]]) expect(Math.abs(y + STREET - ipr)).toBeLessThan(0.25);
  });

  it('zachovává vrchol kříže a zlevňuje geometrii směrem ke vzdálenému zástupci', () => {
    const tris = [0, 1, 2].map((lod) => {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS[site.key](k);
      const b = new THREE.Box3().setFromObject(k.group);
      expect(b.max.y).toBeCloseTo(45.65, 2);
      if (lod === 0) {
        expect(k.walls[0].p).toContain(17.15);
        expect(k.walls.map((w) => w.top)).toEqual([19.7, 35.9]);
      }
      let n = 0;
      k.group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          n += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
          o.geometry.dispose();
        }
      });
      return n;
    });
    console.log('sv. František: trojúhelníky LOD0 / LOD1 / LOD2', tris.join(' / '));
    expect(tris[0]).toBeLessThan(2700);
    expect(tris[1]).toBeLessThan(tris[0]*0.64);
    expect(tris[2]).toBeLessThan(tris[1]*0.5);
  });
});
