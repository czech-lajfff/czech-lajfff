import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exemptAreas, buildGroceries, cleanHours } from '../../tools/lib/groceries.mjs';

const house = { id: 9, p: [0, 0, 20, 0, 20, 10, 0, 10] };
const shop = (id: number, tags: object) => ({ type: 'node', id, tags: { name: 'Značka', brand: 'Značka', ...tags } });

describe('potraviny z OSM pro mapu', () => {
  it('vybere jen potraviny se stěnou v dosahu, vchod dá ven a názvy nepřevezme', () => {
    const { data, dropped } = buildGroceries(
      [shop(1, { shop: 'supermarket', opening_hours: 'Mo-Su  07:00-21:00' }), shop(2, { shop: 'convenience' }), shop(3, { shop: 'books' }), shop(4, { shop: 'convenience' })],
      [{ id: 1, k: 'shop', x: 5, z: 2 }, { id: 2, k: 'shop', x: 100, z: 100 }, { id: 3, k: 'shop', x: 5, z: 2 }, { id: 4, k: 'fuel', x: 5, z: 2 }],
      [house], 'dnes');
    expect(data).toEqual({ version: 2, snapshot: 'dnes', hours: ['Mo-Su 07:00-21:00'], shops: [[1, 5, -1, 1, 0]] });
    expect(dropped).toEqual([2]);
  });

  it('supermarket uvnitř nádraží nebo nemocnice má výjimku ze svátečního zákazu, večerka ji nepotřebuje', () => {
    const corner = (lat: number, lon: number) => ({ lat, lon }), geometry = [corner(-1, -1), corner(-1, 9), corner(9, 9), corner(9, -1)];
    const areas = exemptAreas([{ tags: { building: 'train_station' }, geometry }, { tags: { building: 'yes' }, geometry },
      { tags: { amenity: 'hospital' }, members: [{ role: 'outer', geometry }, { role: 'inner', geometry }] }], (lat, lon) => [lon, lat]);
    expect(areas).toHaveLength(2);
    const { data } = buildGroceries([shop(1, { shop: 'supermarket' }), shop(2, { shop: 'supermarket' }), shop(3, { shop: 'convenience' })],
      [{ id: 1, k: 'shop', x: 5, z: 2 }, { id: 2, k: 'shop', x: 15, z: 2 }, { id: 3, k: 'shop', x: 5, z: 2 }], [house], 'dnes', undefined, areas);
    expect(data.shops.map(s => s[3])).toEqual([2, 1, 0]);
  });

  it('otevírací dobu s volným textem vynechá', () => {
    expect(cleanHours('Mo-Fr 08:00-18:00; PH off')).toBe('Mo-Fr 08:00-18:00; PH off');
    expect(cleanHours('Mo-Fr 08:00-18:00 "dotaz v prodejně"')).toBeNull();
    expect(cleanHours(undefined)).toBeNull();
  });

  it('vydaný soubor je malý, bez názvů a s platnými odkazy', () => {
    const text = readFileSync('public/data/groceries.json', 'utf8'), data = JSON.parse(text);
    expect(text.length).toBeLessThan(45_000);
    expect(Object.keys(data)).toEqual(['version', 'snapshot', 'hours', 'shops']);
    expect(data.shops.length).toBeGreaterThan(800);
    expect(new Set(data.shops.map((s: number[]) => s[0])).size).toBe(data.shops.length);
    expect(data.shops.every((s: number[]) => s.length === 5 && s.every(Number.isInteger) && s[3] <= 2 && s[4] < data.hours.length)).toBe(true);
    // v centru, kde nový hráč začíná, musí být kde nakoupit
    expect(data.shops.filter((s: number[]) => Math.hypot(s[1], s[2]) < 1000).length).toBeGreaterThan(50);
  });
});
