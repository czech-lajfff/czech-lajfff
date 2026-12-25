import { describe, expect, it } from 'vitest';
import { markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { arcadeOpenings, findArcades } from '../../src/world/arcades';
import { bayShops } from '../../src/world/ultra/shopKinds';
import { bayOwners } from '../../src/world/shopFrontPlan';
import { shopSigns, signCovers, type ShopSign } from '../../src/world/shopSignLayout';

function house(reverse = false): PlacedBuilding {
  return { rec: { id: 8, h: 12, p: Float32Array.from(reverse ? [0, 0, 0, 10, 10, 10, 10, 0] : [0, 0, 10, 0, 10, 10, 0, 10]) },
    base: 6, top: 18, streetHeight: () => 7 };
}
describe('štíty v parteru', () => {
  it.each([false, true])('čelo ven u obou orientací (%s), nad chodníkem a mimo roh', reverse => {
    const b = house(reverse);
    markShopEdges([b], [{ x: 1, z: 0.2, k: 'cafe' }, { x: 4, z: 1, k: 'pub' }]);
    const signs = shopSigns([b], () => false);
    // dva podniky na jedné zdi mají každý svou ceduli a nepřekrývají se
    expect(signs).toHaveLength(2);
    const [cafe, pub] = [...signs].sort((a, b) => a.x - b.x);
    expect(cafe).toMatchObject({ nz: -1, slot: 1, z: 0, y: 10.04 });
    expect(pub).toMatchObject({ nz: -1, slot: 3, z: 0 });
    expect(cafe.x).toBeGreaterThan(cafe.width / 2);
    expect(pub.x - pub.width / 2).toBeGreaterThan(cafe.x + cafe.width / 2);
    expect(shopSigns([b], () => true)).toEqual([]);
  });
  it('cedule ani markýza nesahá za výstupek sousedního domu', () => {
    const b = house();
    b.rec.id = 7;
    markShopEdges([b], [{ x: 6.5, z: 0.2, k: 'shop' }]);
    const next = (x: number, z: number) => x > 7 && z > -0.4, [free] = shopSigns([b], () => false), [s] = shopSigns([b], next);
    expect(free.x + free.width / 2).toBeGreaterThan(7);
    expect(s.x + s.width / 2).toBeLessThan(7);
    expect(s.width).toBeGreaterThan(1.8);
  });
  it('cedule stojí nad stejnými poli, která kreslí vnitřek podniku', () => {
    const b = house(), pois = [{ id: 1, x: 2.2, z: 1, k: 'shop' }, { id: 2, x: 7.8, z: 1, k: 'bar' }];
    markShopEdges([b], pois);
    const shops = bayShops(0, 0, 1, 0, 10, pois, new Map()), bay = 10 / shops.length, signs = shopSigns([b], () => false, pois);
    expect(signs).toHaveLength(2);
    for (const s of signs) for (const u of [s.x - s.width / 2, s.x + s.width / 2]) expect(shops[Math.floor(u / bay)].kind).toBe(s.slot === 0 ? 0 : 4);
  });
  it('bod kus za koncem zalomené zdi dá výloze ceduli i vnitřek, vzdálený nebo cizí ne', () => {
    const shops = (u: number, more: { u: number; off: number }[] = []) => bayOwners(10, [{ u, off: 2 }, ...more]);
    expect(new Set(shops(14))).toEqual(new Set([0]));
    expect(new Set(shops(-5))).toEqual(new Set([0]));
    expect(new Set(shops(19))).toEqual(new Set([-1]));
    // provozovna přímo u zdi má přednost před tou za rohem
    expect(new Set(shops(12, [{ u: 1, off: 6 }]))).toEqual(new Set([1]));
    const b = house(), poi = { id: 1, x: 14, z: 1, k: 'restaurant' };
    b.shopEdges = new Set([0]);
    b.signPois = new Map([[0, [poi]]]);
    expect(shopSigns([b], () => false, [poi])).toMatchObject([{ slot: 2, z: 0, nz: -1 }]);
  });
  it('tabule na boční stěně nepřesahuje přes otvor podloubí za rohem', () => {
    const b = house();
    b.rec.p = Float32Array.from([0, 0, 20, 0, 20, 12, 0, 12]);
    b.arcades = findArcades(b.rec.p, [{ p: [-10, 1.8, 30, 1.8], w: 2.5 }]);
    markShopEdges([b], [{ x: 19.8, z: 1.5, k: 'restaurant' }]);
    const [s] = shopSigns([b], () => false), open = arcadeOpenings(b.rec.p, b.arcades).spans.get(1)!;
    expect(open).toHaveLength(1);
    expect(s).toMatchObject({ x: 20, nx: 1 });
    expect(s.z - s.width / 2).toBeGreaterThan(open[0][1]);
    expect(s.z + s.width / 2).toBeLessThan(12);
  });
  it('bod na ulici, ve dvoře ani nekomerční POI štít nedostanou', () => {
    const b = house();
    b.rec.holes = [Float32Array.from([2, 2, 8, 2, 8, 8, 2, 8])];
    markShopEdges([b], [{ x: 2, z: -1, k: 'shop' }, { x: 4, z: 4, k: 'shop' }, { x: 1, z: 1, k: 'museum' }]);
    expect(shopSigns([b], () => false)).toEqual([]);
  });

  it('nad výlohou do 1,5 m od vody vývěska nevisí, dál od vody zůstane', () => {
    const b = house(), floor = b.streetHeight!;
    markShopEdges([b], [{ x: 4, z: 0.2, k: 'pub' }]);
    b.streetHeight = (x, z) => z < 0 ? 5 : floor(x, z);
    b.waterAt = (_x, z) => z < 0 ? 7.9 : undefined;
    expect(shopSigns([b], () => false)).toEqual([]);
    b.waterAt = (_x, z) => z < 0 ? 7.1 : undefined;
    expect(shopSigns([b], () => false)).toEqual([]);
    b.waterAt = (_x, z) => z < -1.6 ? 6 : undefined;
    expect(shopSigns([b], () => false)).toHaveLength(1);
  });

  it('assigns the category to a nearby busy frontage without exposing the venue name', () => {
    const b = house();
    markShopEdges([b], [{ x: 4, z: -1, k: 'shop' }], [], [
      { p: Float32Array.from([0, -5, 10, -5]), w: 6, t: 'residential', crowded: true },
    ]);
    const [sign] = shopSigns([b], () => false);
    expect(sign).toMatchObject({ slot: 0, nz: -1 });
    expect(sign).not.toHaveProperty('name');
  });
});

describe('štít mezi kamerou a postavou', () => {
  // zeď v rovině z = 0, ulice na straně +z; spodní hrana tabule 3,04 m nad chodníkem
  const sign: ShopSign = { x: 0, y: 3.04, z: 0, nx: 0, nz: 1, width: 4, slot: 0, awning: false };
  const feet = { x: 0, y: 0, z: -2 };

  it('zakrývá jen tehdy, když leží na spojnici s hlavou nebo trupem', () => {
    expect(signCovers(sign, { x: 0, y: 4.4, z: 2 }, feet)).toBe(true);
    expect(signCovers(sign, { x: 0, y: 2.4, z: 2 }, feet), 'kamera pod štítem').toBe(false);
    expect(signCovers(sign, { x: 0, y: 9, z: 2 }, feet), 'pohled přes štít').toBe(false);
    expect(signCovers(sign, { x: 0, y: 4.4, z: 2 }, { x: 0, y: 0, z: 1 }), 'postava před štítem').toBe(false);
    expect(signCovers(sign, { x: 5, y: 4.4, z: 2 }, { x: 5, y: 0, z: -2 }), 'vedle štítu').toBe(false);
  });

  it('platí i pro natočenou zeď, rezerva drží štít schovaný o kousek dál', () => {
    const turned = { ...sign, nx: 1, nz: 0 };
    expect(signCovers(turned, { x: 2, y: 4.4, z: 0 }, { x: -2, y: 0, z: 0 })).toBe(true);
    const eye = { x: 2.2, y: 4.4, z: 2 }, beside = { x: 2.2, y: 0, z: -2 };
    expect(signCovers(sign, eye, beside)).toBe(false);
    expect(signCovers(sign, eye, beside, 0.15)).toBe(true);
  });

  it('markýza zakrývá i postavu, kterou by sama tabule nezakryla', () => {
    const eye = { x: 0, y: 4, z: 2.5 }, near = { x: 0, y: 0, z: 0.4 };
    expect(signCovers(sign, eye, near)).toBe(false);
    expect(signCovers({ ...sign, awning: true }, eye, near)).toBe(true);
  });
});
