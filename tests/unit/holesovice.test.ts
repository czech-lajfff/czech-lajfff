import { describe, expect, it } from 'vitest';
import { afterPurchase } from '../../src/player/energy';
import { castPeople } from '../../src/interiors/interiorPeople';
import { marketCast, planParts } from '../../src/attractions/holesoviceRooms';
import {
  artCentreHours, clipRing, HALL, marketColumns, marketHallHours, marketStalls, PLAN_HALF, stallGoods, type StallKind,
} from '../../src/attractions/holesovice';
import type { TileData } from '../../src/data/types';

const D = (y: number, m: number, d: number) => ({ y, m, d });

describe('otevírací doby v Holešovicích', () => {
  it('hala 22 má kratší sobotu, zavřenou neděli a zveřejněné svátky 2026/27', () => {
    expect(marketHallHours(D(2026, 12, 23))).toEqual({ open: 7.5, close: 17 });
    expect(marketHallHours(D(2026, 12, 19))).toEqual({ open: 7.5, close: 14 }); // sobota
    expect(marketHallHours(D(2026, 12, 20))).toBeNull(); // neděle
    expect(marketHallHours(D(2026, 12, 24))).toEqual({ open: 7.5, close: 12 });
    for (const d of [25, 26, 27]) expect(marketHallHours(D(2026, 12, d)), String(d)).toBeNull();
    for (const d of [28, 29, 30]) expect(marketHallHours(D(2026, 12, d))?.close, String(d)).toBe(17);
    expect(marketHallHours(D(2026, 12, 31))?.close).toBe(14);
    expect(marketHallHours(D(2027, 1, 1))).toBeNull();
    expect(marketHallHours(D(2027, 1, 2))?.close).toBe(14);
  });

  it('výstavní sál má zavřené pondělí kromě 28. 12. 2026', () => {
    expect(artCentreHours(D(2026, 12, 21))).toBeNull();
    expect(artCentreHours(D(2026, 12, 28))).toEqual({ open: 11, close: 19 });
    expect(artCentreHours(D(2026, 12, 22))).toEqual({ open: 11, close: 19 });
    expect(artCentreHours(D(2026, 12, 24))).toBeNull();
    expect(artCentreHours(D(2026, 12, 26))).toEqual({ open: 11, close: 19 });
  });
});

describe('hala tržnice', () => {
  const stalls = marketStalls();

  it('žádný stánek není v žádném měsíci prázdný a sezónní zboží sedí na měsíc', () => {
    const kinds = new Set(stalls.map(s => s.kind));
    expect([...kinds].sort()).toEqual(['bakery', 'cheese', 'flowers', 'fruit', 'honey', 'snacks', 'vegetables'] satisfies StallKind[]);
    for (let month = 1; month <= 12; month++) for (const kind of kinds) expect(stallGoods(kind, month).length, `${kind} ${month}`).toBeGreaterThan(0);
    const keys = (month: number) => stallGoods('fruit', month).map(i => i.key);
    expect(keys(12)).not.toContain('market.item.strawberries');
    expect(keys(6)).toContain('market.item.strawberries');
    expect(keys(9)).toContain('market.item.plums');
  });

  it('stánky a sloupy jsou uvnitř haly a ulička i příčný průchod zůstávají volné', () => {
    for (const s of stalls) {
      expect(Math.abs(s.x) + 0.7).toBeLessThan(HALL.hw);
      expect(Math.abs(s.z) + 2.1).toBeLessThan(HALL.hl);
      expect(Math.abs(s.z) - 2.1).toBeGreaterThan(2);
    }
    for (const c of marketColumns()) expect(Math.abs(c.x) - 0.17).toBeGreaterThan(7);
  });

  it('prodavači stojí za pultem, nakupující v uličce a otočení proti sobě', () => {
    const cast = marketCast(stalls);
    expect(new Set(cast.staff.map(s => `${s.x}|${s.z}`)).size).toBe(stalls.length);
    for (const p of cast.stands) expect(Math.abs(p.x) > 2.9 && Math.abs(p.x) < 7.2, `${p.x}`).toBe(true);
    for (const s of cast.staff) expect(Math.abs(s.x) < 1.1 || Math.abs(s.x) > 9, `${s.x}`).toBe(true);
    for (const route of cast.routes) for (const p of route) expect(Math.abs(p.x) < 7 && Math.abs(p.z) < HALL.hl - 1).toBe(true);
    const people = castPeople(cast, 10, 5);
    expect(people.filter(p => p.role === 'staff')).toHaveLength(10);
    expect(people.length).toBeGreaterThan(24);
  });

  it('jídlo z trhu doplní energii, med a kytice ne', () => {
    expect(afterPurchase(50, 'market.item.apples')).toBe(55);
    expect(afterPurchase(50, 'market.item.kolac')).toBe(55);
    expect(afterPurchase(50, 'market.item.honey')).toBe(50);
    expect(afterPurchase(50, 'market.item.bouquet')).toBe(50);
  });
});

describe('půdorysy ve výstavním sále', () => {
  it('ořez drží obrys ve čtverci a vynechá budovy mimo', () => {
    expect(clipRing([10, 10, 20, 10, 20, 20, 10, 20], 0, 0, 15)).toEqual(expect.arrayContaining([[10, 10], [15, 10], [15, 15], [10, 15]]));
    expect(clipRing([30, 30, 40, 30, 40, 40], 0, 0, 15)).toEqual([]);
  });

  it('budovu na hraně dlaždic nakreslí jednou, sever nahoře a dvůr jako díru', () => {
    const building = { id: 1, p: [-20, -60, 20, -60, 20, -20, -20, -20], holes: [[-5, -45, 5, -45, 5, -35, -5, -35]], h: 12 };
    const tile = { buildings: [building] } as unknown as TileData;
    const shapes: { y: number; holes: number; h: number }[] = [];
    planParts([tile, tile], [0, 0], 1 / PLAN_HALF, (shape, h) => shapes.push({ y: shape.getPoints()[0].y, holes: shape.holes.length, h }));
    expect(shapes).toEqual([{ y: 0.3, holes: 1, h: 12 }]);
  });
});
