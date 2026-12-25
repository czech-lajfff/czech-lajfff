import { readFileSync } from 'node:fs';
import { Box3, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeLod, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { TowerKit } from '../../src/world/towerModels';
import { WATER_TOWER_MODELS } from '../../src/world/waterTowers';

const data = (file: string) => readFileSync(new URL(`../../public/data/world/${file}`, import.meta.url));
const scenarios = [
  { key: 'sitkovWater', height: 51.5, hidden: [574697893, 574421394], kept: [7649964, 489860990, 489860997, 489861000] },
  { key: 'oldTownWater', height: 53, hidden: [30619195, 492321197, 492321198, 563266898], kept: [30619191, 30619194] },
  { key: 'petrzilkaWater', height: 34, hidden: [88827045], kept: [511028099] },
];
const lod = decodeLod(data('lod.bin')).tiles.flatMap((t) => t.buildings);
const siteOf = (key: string) => TOWERS.find((s) => s.key === key)!;
const levels = (key: string, level: number) => {
  const kit = new TowerKit();
  kit.lod = level;
  WATER_TOWER_MODELS[key]!(kit);
  return kit;
};
const triangles = (k: TowerKit) => k.group.children.reduce((sum, o) => {
  const g = (o as Mesh).geometry;
  return sum + (g.index?.count ?? g.getAttribute('position').count) / 3;
}, 0);

describe('Vltavské vodárenské věže', () => {
  for (const { key, height, hidden, kept } of scenarios) {
    it(`${key}: rámec a skrytí jen vlastních částí OSM`, () => {
      const t = siteOf(key), [x, z] = t.c;
      const tile = decodeTile(data(tileFile(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))));
      expect(t.ids).toEqual(hidden);
      for (const id of hidden) {
        const part = tile.buildings.find(b => b.id === id);
        expect(part, `část ${id}`).toBeDefined();
        expect(isHiddenBuilding(part!)).toBe(true);
      }
      for (const id of kept) {
        const part = tile.buildings.find(b => b.id === id);
        expect(part, `sousední dům ${id}`).toBeDefined();
        expect(isHiddenBuilding(part!)).toBe(false);
      }
      expect(lod.some(b => b.id === t.ref && isHiddenBuilding(b))).toBe(true);

      const p = tile.buildings.find(b => b.id === t.ref)!.p;
      const u: number[] = [], v: number[] = [];
      const c = Math.cos(t.a), s = Math.sin(t.a);
      for (let i = 0; i < p.length; i += 2) {
        u.push((p[i] - x) * c + (p[i + 1] - z) * s);
        v.push(-(p[i] - x) * s + (p[i + 1] - z) * c);
      }
      for (const [q, size] of [[u, t.w], [v, t.d]] as const) {
        expect(Math.min(...q)).toBeCloseTo(-size / 2, 1);
        expect(Math.max(...q)).toBeCloseTo(size / 2, 1);
      }
    });
    it(`${key}: všechny LOD zachovají vrchol i půdorys kolize`, () => {
      const k = [0, 1, 2].map(n => levels(key, n));
      const [x, z] = siteOf(key).c;
      for (const kit of k) {
        const bounds = new Box3().setFromObject(kit.group, true);
        expect(bounds.max.y).toBeCloseTo(height, 3);
        expect(bounds.min.y).toBeCloseTo(-kit.under, 3);
        expect(kit.walls).toEqual(k[0].walls);
        expect(kit.walls).toHaveLength(1);
        const t = siteOf(key);
        expect(kit.walls[0].p).toEqual([-t.w / 2, -t.d / 2, t.w / 2, -t.d / 2, t.w / 2, t.d / 2, -t.w / 2, t.d / 2]);
        expect(kit.walls[0].top).toBeGreaterThan(24);
      }
      expect(triangles(k[0])).toBeGreaterThan(triangles(k[1]));
      expect(triangles(k[1])).toBeGreaterThan(triangles(k[2]));
      expect(siteOf(key).noProxy, `${x}, ${z}`).toBeUndefined();
    });
  }

  it('součet plných modelů se vejde do 3 000 trojúhelníků', () => {
    const rows = scenarios.map(({ key }) => [0, 1, 2].map(n => triangles(levels(key, n))));
    expect(rows.reduce((sum, [near]) => sum + near, 0)).toBeLessThanOrEqual(3000);
    console.log('Trojúhelníky LOD0/1/2 (Šítkovská, Staroměstská, Petržilkovská):', rows.map(row => row.join('/')).join(', '));
  });

  it('Šítkovská je o 0,42 m vychýlená k jihovýchodu i na vzdáleném zástupci', () => {
    const a = siteOf('sitkovWater').a;
    for (const level of [0, 1, 2]) {
      const k = levels('sitkovWater', level);
      const top = new Vector3();
      k.group.traverse(o => {
        if (!(o instanceof Mesh)) return;
        const p = o.geometry.getAttribute('position');
        for (let i = 0; i < p.count; i++) if (p.getY(i) > top.y) top.fromBufferAttribute(p, i);
      });
      top.applyAxisAngle(new Vector3(0, 1, 0), -a);
      expect(top.x).toBeCloseTo(0.42 * Math.SQRT1_2, 3);
      expect(top.z).toBeCloseTo(0.42 * Math.SQRT1_2, 3);
    }
  });

  it('skla oken i vikýřů leží nejvýš 15 cm před plochou za nimi, z dálky 30 cm', () => {
    for (const { key } of scenarios) for (const level of [0, 1]) {
      const k = levels(key, level), [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
      k.group.updateMatrixWorld(true);
      let panes = 0;
      for (const o of k.group.children as Mesh[]) {
        if ((o.material as MeshStandardMaterial).color.getHexString() !== '34312c') continue;
        const p = o.geometry.getAttribute('position');
        for (let i = 0; i < p.count; i += 3) {
          a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
          const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize().negate();
          const from = a.clone().add(b).add(c).divideScalar(3).addScaledVector(n, 0.002);
          const [hit] = new Raycaster(from, n, 0, 5).intersectObject(k.group);
          expect(hit?.distance, `${key} LOD${level} ${from.toArray().map(v => v.toFixed(2)).join(' ')}`).toBeLessThan(level ? 0.3 : 0.15);
          panes++;
        }
      }
      expect(panes).toBeGreaterThan(20);
    }
  });

  it('ciferník pro dálku leží v jedné rovině bez překryvů a má nejvýš 60 trojúhelníků', () => {
    const k = levels('oldTownWater', 1), a = new Vector3(), b = new Vector3(), c = new Vector3();
    const front = Math.max(...k.group.children.flatMap(o => {
      const g = (o as Mesh).geometry;
      const color = ((o as Mesh).material as MeshStandardMaterial).color.getHexString();
      return color === 'e3ded0' ? Array.from({ length: g.getAttribute('position').count }, (_, i) => g.getAttribute('position').getZ(i)) : [];
    }));
    let area = 0, count = 0;
    for (const o of k.group.children as Mesh[]) {
      const p = o.geometry.getAttribute('position');
      if (!['e3ded0', '615847', '34312c'].includes((o.material as MeshStandardMaterial).color.getHexString())) continue;
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
        if (a.y < 34 || [a, b, c].some(v => Math.abs(v.z - front) > 1e-4)) continue;
        area += b.clone().sub(a).cross(c.clone().sub(a)).z / 2; count++;
      }
    }
    expect(count).toBeGreaterThan(20);
    expect(count).toBeLessThanOrEqual(60);
    // součet ploch se rovná celému osmiúhelníku: nic se nepřekrývá, nechybí ani nemíří dozadu
    expect(area).toBeCloseTo(2 * Math.SQRT2 * 1.45 ** 2, 4);
  });
});
