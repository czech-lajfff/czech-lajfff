// Zahrádky kaváren (#213): rozmístění stolků před podnikem (tools/lib/cafes.mjs) a sezóna ve hře.
import { describe, it, expect } from 'vitest';
// @ts-expect-error pipeline je čisté JS bez typů
import { SegIndex } from '../../tools/lib/furniture.mjs';
// @ts-expect-error pipeline je čisté JS bez typů
import { placeGarden, fillGarden, hasGarden, PASSAGE_CAR, PED_AXIS_CLEAR, MAX_ROWS, PLANTER_OFFSET } from '../../tools/lib/cafes.mjs';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { footSegs, gardenSeason } from '../../src/city/StreetFurniture';
import { Collision } from '../../src/world/Collision';
import { furnitureMeshes, FURN, FURN_FOOT } from '../../src/city/furnitureModels';

const kinds = (a: number[]) => { const o: string[] = []; for (let i = 2; i < a.length; i += 4) o.push(FURN_KINDS[a[i]]); return o; };
const of = (a: number[], k: string) => { const o: number[][] = []; for (let i = 0; i < a.length; i += 4) if (FURN_KINDS[a[i + 2]] === k) o.push([a[i], a[i + 1], a[i + 3]]); return o; };

/** silnice v ose x (z = 0), polovina šířky `half`; dům severně (z < −facade) */
function street(half: number, car: boolean, facade: number) {
  const roads = new SegIndex();
  roads.add([-100, 0, 100, 0], half, car);
  return { roads, blocked: (_x: number, z: number) => z < -facade };
}

describe('zahrádka před podnikem', () => {
  it('podnik s outdoor_seating=yes', () => {
    expect(hasGarden({ amenity: 'cafe', outdoor_seating: 'yes' })).toBe(true);
    expect(hasGarden({ amenity: 'cafe', outdoor_seating: 'no' })).toBe(false);
    expect(hasGarden({ shop: 'bakery', outdoor_seating: 'yes' })).toBe(false);
  });

  it('široký chodník u silnice: dvě řady podél fasády, průchod u obrubníku volný', () => {
    const { roads, blocked } = street(5, true, 12);
    const g = placeGarden(0, -15, roads, blocked);
    const t = of(g, 'cafe_table');
    expect(t.length).toBeGreaterThanOrEqual(6);
    const rows = new Set(t.map((p) => p[1]));
    expect(rows.size).toBe(MAX_ROWS);
    for (const [x, z, h] of t) {
      expect(-z).toBeGreaterThan(5 + PASSAGE_CAR + 0.4); // průchod
      expect(-z).toBeLessThan(12 - 0.5); // ne v domě
      expect(Math.abs(Math.cos(h))).toBeCloseTo(1); // delší strana stolku podél ulice
      expect(Math.abs(x)).toBeLessThan(8);
    }
    expect(kinds(g)).toContain('parasol');
    expect(of(g, 'planter').length).toBe(2);
  });

  it('truhlíky stojí za krajními stolky, kolizní obdélníky se podélně nepřekrývají', () => {
    expect(PLANTER_OFFSET).toBeGreaterThanOrEqual(FURN_FOOT.cafe_table[0] + FURN_FOOT.planter[0]);
    const { roads, blocked } = street(5, true, 12); // ulice v ose x, fasáda na sever
    const g = placeGarden(0, -15, roads, blocked);
    const tables = of(g, 'cafe_table');
    const planters = of(g, 'planter');
    expect(planters.length).toBe(2);
    for (const [px, pz, ph] of planters) {
      // truhlík je v hloubce poslední řady stolků (stejné z)
      const row = tables.filter(([, z]) => Math.abs(z - pz) < 1e-6);
      expect(row.length, 'řada stolků u truhlíku').toBeGreaterThan(0);
      // podélná poloosa truhlíku (lokální x = podél ulice)
      const planterHalf = Math.abs(Math.cos(ph)) * FURN_FOOT.planter[0] + Math.abs(Math.sin(ph)) * FURN_FOOT.planter[1];
      const side = Math.sign(px);
      const edge = row.filter(([x]) => Math.sign(x) === side).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))[0];
      const [tx, , th] = edge;
      const tableHalf = Math.abs(Math.cos(th)) * FURN_FOOT.cafe_table[0] + Math.abs(Math.sin(th)) * FURN_FOOT.cafe_table[1];
      const gap = Math.abs(px - tx) - tableHalf - planterHalf;
      expect(gap, `mezera mezi stolekem a truhlíkem ${gap.toFixed(3)} m`).toBeGreaterThan(0);
    }
  });

  it('úzký chodník u silnice: nic', () => {
    const { roads, blocked } = street(5, true, 7.5);
    expect(placeGarden(0, -10, roads, blocked)).toEqual([]);
  });

  it('úzký chodník, kam se jedna řada vejde: stolek i truhlík zůstanou před fasádou a mimo průchod', () => {
    const { roads, blocked } = street(5, true, 8.5); // chodník 3,5 m
    const g = placeGarden(0, -10, roads, blocked);
    expect(of(g, 'cafe_table').length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < g.length; i += 4) {
      const [, z, kind, h] = g.slice(i, i + 4);
      const k = FURN_KINDS[kind] as 'cafe_table' | 'planter';
      if (k !== 'cafe_table' && k !== 'planter') continue;
      if (k === 'cafe_table') expect(Math.abs(Math.cos(h))).toBeCloseTo(1); // židle podél fasády, ne do průchodu
      const [hx, hz] = FURN_FOOT[k];
      // lokální +x → (cos h, −sin h), lokální +z → (sin h, cos h); poloosy v normále k ulici (osa z)
      const normal = Math.abs(Math.sin(h)) * hx + Math.abs(Math.cos(h)) * hz;
      expect(Math.abs(z) - normal, `${k} do průchodu`).toBeGreaterThanOrEqual(5 + PASSAGE_CAR - 0.05);
      expect(Math.abs(z) + normal, `${k} do fasády`).toBeLessThanOrEqual(8.5 + 0.05);
    }
  });

  it('chodník zakreslený zvlášť: jedna řada těsně u fasády, pruh u osy volný', () => {
    const { roads, blocked } = street(1.25, false, 2);
    const t = of(placeGarden(0, -4, roads, blocked), 'cafe_table');
    expect(t.length).toBeGreaterThanOrEqual(3);
    for (const [, z] of t) {
      expect(-z - 0.45).toBeGreaterThanOrEqual(PED_AXIS_CLEAR - 0.06); // poloha zaokrouhlená na 0,1 m
      expect(-z).toBeLessThan(2 - 0.5);
    }
  });

  it('žádnému podniku ve fixtuře neblokuje přístup stolek ani truhlík', () => {
    const { roads, blocked } = street(5, true, 12);
    // Fixture: pět podniků podél jedné fasády (z = -12), zahrádka uprostřed.
    const businesses = [-5.5, -3, 0, 1.5, 4.2];
    const access: number[] = [];
    for (const x of businesses) access.push(x, -12);
    const g = placeGarden(0, -15, roads, blocked, null, access);
    const terrain = { bbox: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 }, heightAt: () => 0, water: { pool: () => 0 } };
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    c.addSegs('wall', [{ ax: -100, az: -12, bx: 100, bz: -12, base: 0, top: 12, id: 1 }]);
    const segs = [];
    for (let i = 0; i < g.length; i += 4) {
      const kind = FURN_KINDS[g[i + 2]] as 'cafe_table' | 'planter' | 'parasol';
      if (kind !== 'cafe_table' && kind !== 'planter') continue;
      const [hx, hz, height] = FURN_FOOT[kind];
      segs.push(...footSegs(g[i], g[i + 1], g[i + 3], hx, hz, -.3, height));
    }
    c.addSegs('garden', segs);
    for (const x of businesses) {
      // Dveře leží 0,9 m uvnitř budovy; přístup musí být zvenku do 2,2 m od dveří.
      const doorX = x, doorZ = -12 - 0.9;
      let found = false;
      for (let px = x - 1.8; px <= x + 1.8 && !found; px += 0.05) {
        for (let pz = -12 + 0.36; pz <= -12 + 2.2 && !found; pz += 0.05) {
          if (Math.hypot(px - doorX, pz - doorZ) >= 2.2) continue;
          if (!c.resolve(px, pz, .35, 0).hit) found = true;
        }
      }
      expect(found, `podnik x=${x}`).toBe(true);
    }
  });

  it('truhlík nestojí v přístupu k podniku', () => {
    const { roads, blocked } = street(5, true, 12);
    const base = placeGarden(0, -15, roads, blocked);
    const planters = of(base, 'planter');
    expect(planters.length).toBe(2);
    // druhá přístupová značka leží u truhlíku; první drží ukotvení průchodu u středu
    const g = placeGarden(0, -15, roads, blocked, null, [0, -12, planters[0][0], -12]);
    const kept = of(g, 'planter');
    expect(kept.length).toBe(1);
    expect(kept[0][0]).not.toBeCloseTo(planters[0][0], 5);
  });

  it('zakreslená plocha bez dveří zachová původní rozmístění', () => {
    const roads = new SegIndex();
    roads.add([-100, 20, 100, 20], 3, true);
    const ring = [0, 0, 8, 0, 8, 5, 0, 5, 0, 0];
    const table = FURN_KINDS.indexOf('cafe_table'), parasol = FURN_KINDS.indexOf('parasol');
    expect(fillGarden(ring, roads, () => false, [])).toEqual([
      1, 0.9, table, 0, 1.9, 0.9, parasol, 0, 2.8, 0.9, table, 0,
      4.8, 0.9, table, 0, 5.7, 0.9, parasol, 0, 6.7, 0.9, table, 0,
      1, 2.6, table, 0, 2.8, 2.6, table, 0, 3.8, 2.6, parasol, 0,
      4.8, 2.6, table, 0, 6.7, 2.6, table, 0, 7.6, 2.6, parasol, 0,
    ]);
  });

  it('zakreslená plocha: stolky uvnitř obrysu, slunečníky', () => {
    const roads = new SegIndex();
    roads.add([-100, 20, 100, 20], 3, true);
    const ring = [0, 0, 8, 0, 8, 5, 0, 5, 0, 0];
    const g = fillGarden(ring, roads, () => false);
    const t = of(g, 'cafe_table');
    expect(t.length).toBe(4 * 2);
    for (const [x, z, h] of t) {
      expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(8); expect(z).toBeGreaterThan(0); expect(z).toBeLessThan(5);
      expect(Math.abs(Math.cos(h))).toBeCloseTo(1); // delší strana stolku podél nejdelší strany obrysu
    }
    expect(kinds(g)).toContain('parasol');
  });
});

describe('zahrádky ve hře', () => {
  it('sezóna od dubna do října', () => {
    expect(gardenSeason(new Date(2026, 2, 31))).toBe(false);
    expect(gardenSeason(new Date(2026, 3, 1))).toBe(true);
    expect(gardenSeason(new Date(2026, 9, 31))).toBe(true);
    expect(gardenSeason(new Date(2026, 10, 1))).toBe(false);
    expect(gardenSeason(new Date(2026, 11, 9))).toBe(false);
  });

  it('modely stolku, slunečníku a truhlíku: plný i hrubý, s kolizí', () => {
    const near = furnitureMeshes(0), far = furnitureMeshes(1);
    for (const k of ['cafe_table', 'parasol', 'planter'] as const) {
      const i = FURN.indexOf(k);
      expect(near[i].verts).toBeGreaterThan(0);
      expect(far[i].verts).toBeLessThanOrEqual(near[i].verts);
      expect(near[i].verts / 3).toBeLessThanOrEqual(260);
      expect(FURN_FOOT[k][2]).toBeGreaterThan(0);
    }
  });
});
