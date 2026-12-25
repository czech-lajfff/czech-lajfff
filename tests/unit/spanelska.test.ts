import { readFileSync } from 'node:fs';
import { Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { LANDMARKS } from '../../src/data/landmarks';
import { getLanguage, setLanguage } from '../../src/i18n';
import { buildingStyle } from '../../src/world/buildingGeometry';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';

function tile(tx: number, tz: number) {
  return decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(tx, tz)}`, import.meta.url))).buildings;
}

describe('Španělská synagoga a průčelí sv. Voršily (#215)', () => {
  it('ponechá české vlastní jméno a popis překládá až při čtení', () => {
    const site = LANDMARKS.find((l) => l.id === 'spanelska-synagoga')!;
    const prev = getLanguage();
    try {
      setLanguage('cs');
      expect(site.name).toBe('Španělská synagoga');
      expect(site.info).toContain('maurském slohu');
      setLanguage('en');
      expect(site.name).toBe('Španělská synagoga');
      expect(site.info).toContain('Moorish Revival');
    } finally {
      setLanguage(prev);
    }
  });

  it('nahradí jen části synagogy, ne sousedící budovy', () => {
    const site = TOWERS.find((t) => t.key === 'spanishSynagogue')!;
    const buildings = tile(-1, -1);
    expect(buildings.filter((b) => b.name === site.name).map((b) => b.id)).toEqual(site.ids);
    for (const id of site.ids) expect(isHiddenBuilding(buildings.find((b) => b.id === id)!)).toBe(true);
    for (const id of [27376126, 30825023, 30825025])
      expect(isHiddenBuilding(buildings.find((b) => b.id === id)!)).toBe(false);
  });

  it('všechny tři LOD jdou do matné dávky; hrubší skutečně šetří geometrii', () => {
    const triangles = [0, 1, 2].map((lod) => {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS.spanishSynagogue(k);
      let tris = 0;
      k.group.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        expect(o.material).toBeInstanceOf(MeshStandardMaterial);
        expect(o.material.metalness).toBe(0);
        expect(o.material.map).toBeNull();
        tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3;
      });
      expect(k.walls.some((w) => w.top >= 13)).toBe(true);
      return tris;
    });
    console.log('Španělská synagoga: trojúhelníky LOD0/1/2:', triangles.join(' / '));
    expect(triangles[0]).toBeLessThan(2200);
    expect(triangles[1]).toBeLessThan(triangles[0] * 0.65);
    expect(triangles[2]).toBeLessThan(triangles[1] * 0.6);
  });

  it('nahrazuje barvu pouze u průčelí sv. Voršily, stejně s názvem i bez něj', () => {
    const front = tile(-1, 1).find((b) => b.id === 28517376)!;
    expect(front.c).toBe('pink');
    expect(buildingStyle(front).facade).toBe('#d6a396');
    expect(buildingStyle({ ...front, name: undefined }).facade).toBe('#d6a396');
    expect(buildingStyle({ ...front, id: 0 }).facade).not.toBe('#d6a396');
  });
});
