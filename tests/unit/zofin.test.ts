import { readFileSync } from 'node:fs';
import { Mesh } from 'three';
import { describe, it, expect } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { setLanguage } from '../../src/i18n';
import { LANDMARKS } from '../../src/data/landmarks';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit, TOWER_MODELS } from '../../src/world/towerModels';
import { STAIRS, TERRACE, ZOFIN, zofinInView, zofinLocal, zofinTerraceFloor, zofinWorld } from '../../src/world/zofinLayout';

describe('Palác Žofín', () => {
  it('odděluje palác od Šítkovské věže a zachová pavilon, přístřešek i Mánes', () => {
    const read = (file: string) => decodeTile(readFileSync(new URL(`../../public/data/world/${file}.bin`, import.meta.url))).buildings;
    const buildings = [...read('t_-2_1'), ...read('t_-2_2')];
    expect(new Set(buildings.filter(b => b.name === 'palác Žofín' && isHiddenBuilding(b)).map(b => b.id))).toEqual(new Set(ZOFIN.ids));
    for (const id of [1270978284, 1340568465, 7649964, 489860990, 489860997, 489861000]) {
      const b = buildings.find(b => b.id === id);
      expect(b).toBeDefined();
      expect(isHiddenBuilding(b!)).toBe(false);
    }
    for (const id of [574421394, 574697893]) {
      const part = buildings.find(b => b.id === id);
      expect(part).toBeDefined();
      expect(TOWERS.filter(t => t.ids.includes(id)).map(t => t.key)).toEqual(['sitkovWater']);
      expect(isHiddenBuilding(part!)).toBe(true);
    }
  });

  it('obě ramena navazují na terasu a mimo ni nezvedají povrch zahrady', () => {
    const top = 7;
    for (const x of STAIRS.centers) {
      expect(zofinTerraceFloor(x, TERRACE.back, top)).toBeCloseTo(top + STAIRS.rise);
      expect(zofinTerraceFloor(x, (TERRACE.back + STAIRS.end) / 2, top)).toBeCloseTo(top + STAIRS.rise / 2);
      expect(zofinTerraceFloor(x, STAIRS.end, top)).toBe(top);
    }
    expect(zofinTerraceFloor(0, TERRACE.back, top)).toBe(top);
    expect(zofinTerraceFloor(0, TERRACE.front + 0.01, top)).toBeUndefined();
    const [x, z] = zofinLocal(...zofinWorld(TERRACE.left, TERRACE.front));
    expect(x).toBeCloseTo(TERRACE.left);
    expect(z).toBeCloseTo(TERRACE.front);
  });

  it('nízká silueta se skryje za zástavbou s hysterezí, při pohledu shora zůstane', () => {
    const [x, z] = ZOFIN.c;
    expect(zofinInView(x + 905, 15, z, true)).toBe(true);
    expect(zofinInView(x + 945, 15, z, false)).toBe(true);
    expect(zofinInView(x + 945, 15, z, true)).toBe(false);
    expect(zofinInView(x + 965, 15, z, false)).toBe(false);
    expect(zofinInView(x + 1500, 60, z, true)).toBe(true);
  });

  it('má tři klesající úrovně v jediné matné dávce', () => {
    let prev = Infinity;
    for (const [lod, cap] of [3700, 730, 510].entries()) {
      const k = new TowerKit();
      k.lod = lod;
      TOWER_MODELS.zofin(k);
      let tris = 0;
      for (const m of k.group.children) {
        expect(m).toBeInstanceOf(Mesh);
        const { geometry, material } = m as Mesh;
        expect(material).toMatchObject({ metalness: 0, roughness: 0.92 });
        tris += (geometry.index?.count ?? geometry.attributes.position.count) / 3;
        geometry.dispose();
      }
      console.log(`Žofín LOD${lod}: ${tris} trojúhelníků`);
      expect(tris).toBeLessThan(prev);
      expect(tris).toBeLessThanOrEqual(cap);
      prev = tris;
    }
  });

  it('fotopas překládá název i popis při změně jazyka', () => {
    const entry = LANDMARKS.find((lm) => lm.id === 'zofin')!;
    try {
      expect(entry.name).toBe('Palác Žofín');
      expect(entry.info).toContain('Slovanský sjezd');
      setLanguage('en');
      expect(entry.name).toBe('Žofín Palace');
      expect(entry.info).toContain('Slavic Congress');
    } finally { setLanguage('cs'); }
  });
});
