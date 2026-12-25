import { CELETNA, PLAN, SIDES, Y, roofs } from '../../src/world/municipalPlan';
import { expect, it } from 'vitest';
import type { Mesh } from 'three';
import { readFileSync } from 'node:fs';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { municipalHouse } from '../../src/world/municipalHouse';
import { TowerKit } from '../../src/world/towerModels';

it('Obecní dům nahrazuje sedm částí paláce, most přes ulici kreslí Prašná brána', () => {
  const site = TOWERS.find(t => t.key === 'municipalHouse')!;
  const records = [[0,-1], [0,0], [1,-1]].flatMap(([x,z]) => decodeTile(readFileSync(new URL(
    '../../public/data/world/' + tileFile(x, z), import.meta.url))).buildings);
  const palace = records.filter(b => b.name === 'Obecní dům' || [482524693, 482524694, 482524695].includes(b.id));
  expect(new Set(palace.map(b => b.id))).toEqual(new Set(site.ids));
  expect(palace.every(isHiddenBuilding)).toBe(true);
  expect(site.ids).not.toContain(225234255);
  expect(TOWERS.find(t => t.key === 'powder')!.ids).toContain(225234255);
});

it('rozpočet siluety, středního a blízkého modelu Obecního domu', () => {
  const triangles = [0, 1, 2].map(lod => {
    const kit = new TowerKit();
    kit.lod = lod;
    municipalHouse(kit);
    let count = 0;
    kit.group.traverse(o => {
      const geo = (o as Mesh).geometry;
      if (geo) count += (geo.index?.count ?? geo.attributes.position.count) / 3;
    });
    return count;
  });
  console.log('Obecní dům, trojúhelníky LOD0/1/2:', triangles.join(' / '));
  for (const [i, cap] of [18000, 5000, 1500].entries()) expect(triangles[i]).toBeLessThan(cap);
});

it('pavilon k Celetné navazuje na dvorní křídlo bez posunu obvodu', () => {
  const court = SIDES[10];
  expect(CELETNA.a).toEqual(PLAN[9]);
  expect(CELETNA.b).toEqual(court.a);
  expect(court.b).toEqual(PLAN[10]);
  expect(CELETNA.len + court.len).toBeCloseTo(Math.hypot(PLAN[9][0]-PLAN[10][0], PLAN[9][1]-PLAN[10][1]));
  expect(CELETNA.kind).toBe('pavilion');
  expect(CELETNA.bays).toEqual([CELETNA.len / 2]);
  expect(court.bays[0]).toBeGreaterThan(1);
  for (const lod of [0,1,2]) {
    const tiles = roofs(lod).filter(face => face.skin === 'tile' && face.p.every(([x,y,z]) => x < 0 && z > 20 && y >= Y.court));
    expect(tiles.some(face => face.p.some(([,y]) => y === 27.5))).toBe(true);
    expect(tiles.some(face => face.p.some(([,y]) => y === 32.6))).toBe(true);
  }
});
