import { CELETNA, GATE, gate, PLAN, SIDES, Y, roofs, streetPlan } from '../../src/world/municipalPlan';
import { expect, it } from 'vitest';
import { Raycaster, Vector3, type Mesh, type MeshStandardMaterial } from 'three';
import { LIT_SHOP } from '../../src/world/nightGlass';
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
  expect(CELETNA.kind).toBe('street');
  expect(CELETNA.bays).toHaveLength(3);
  expect(streetPlan(CELETNA).supports).toHaveLength(2);
  expect(streetPlan(SIDES[8]).gables).toHaveLength(2);
  expect(court.kind).toBe('street');
  expect(court.bays[0]).toBeGreaterThan(1);
  for (const lod of [0,1,2]) {
    const faces = roofs(lod);
    const ridge = faces.filter(f => f.p.length === 4 && f.p.every(([x, y]) => x < 0 && y >= 25.2)
      && f.p.filter(([, y]) => y === 27.5).length === 2);
    expect(ridge.map(f => f.skin).sort()).toEqual(['lead', 'lead', 'tile']);
    expect(faces.some(f => f.p.some(([x,y,z]) => x < 0 && z > 20 && y > 29))).toBe(false);
    const [ax, az] = CELETNA.a, [bx, bz] = CELETNA.b;
    const along = ([x,,z]: number[]) => ((x-ax)*(bx-ax) + (z-az)*(bz-az)) / CELETNA.len;
    const gable = faces.find(f => f.skin === 'trim' && f.p.some(([,y]) => Math.abs(y-28.07) < 0.001))!;
    const span = gable.p.map(along);
    expect(Math.min(...span) + Math.max(...span)).toBeCloseTo(CELETNA.len);
    if (lod < 2) {
      const panes = faces.filter(f => f.skin === 'glass' && f.p.some(([,y]) => y === 22.35));
      expect(panes).toHaveLength(1);
      expect(faces.filter(f => f.skin === 'trim' && f.p.some(([,y]) => y === 25.95))).toHaveLength(2);
    }
  }
});

it('patky konzol leží na zdivu mezi okny a vikýře nechávají místo štítům', () => {
  for (const s of [SIDES[8], CELETNA]) {
    const { supports, foot, width } = streetPlan(s);
    for (const t of supports) for (const offset of foot.offsets) for (const window of s.bays) {
      expect(Math.abs(t + offset - window)).toBeGreaterThan(width / 2 + foot.halfWidth + 0.16);
    }
  }
  const { gables, dormers } = streetPlan(SIDES[8]);
  expect(dormers).toHaveLength(5);
  for (const t of dormers) for (const g of gables) expect(Math.abs(t - g)).toBeGreaterThan(2.2 + 0.58);
});

it('u všech tří vstupů odděluje svítící skla křídel a nadsvětlíků tmavý rám', () => {
  const kit = new TowerKit();
  municipalHouse(kit);
  kit.group.updateMatrixWorld(true);
  const inward = new Vector3(-GATE.n[0], 0, -GATE.n[1]);
  const colour = (u: number, y: number) => {
    const [x, z] = gate(u, 0);
    const ray = new Raycaster(new Vector3(x, y, z), inward, 0, 1);
    const hit = ray.intersectObject(kit.group)[0].object as Mesh;
    return '#' + (hit.material as MeshStandardMaterial).color.getHexString();
  };
  for (const x of [-3, 0, 3]) {
    for (const y of [1.6, 4, 5.7]) {
      expect(colour(x, y)).toBe('#54302b');
      for (const e of [-1, 1]) expect(colour(x + e * 0.57, y)).toBe(LIT_SHOP);
    }
    for (const y of [0.4, 2.78, 5.08]) expect(colour(x + 0.57, y)).toBe('#54302b');
  }
});
