// Domovní čísla z OSM (tools/lib/houseNumbers.mjs): čp./čo., strana od vchodu, výběr uliční stěny a přiřazení k domu.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { parseHouseNumbers, besideEntrance, selectFrontage, assignHouseNumbers } from '../../tools/lib/houseNumbers.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { toLatLon } from '../../tools/lib/proj.mjs';

type Building = { id: number; h: number; p: number[]; holes?: number[][] };
type Road = { name?: string; p: number[]; bp?: number; arc?: number; tunnel?: boolean; bridge?: boolean; layer?: number; w?: number };
type Entry = {
  type: 'node' | 'way';
  id: number;
  lat?: number;
  lon?: number;
  geometry?: { lat: number; lon: number }[];
  tags: Record<string, string | undefined>;
};

const box = (id: number, x0: number, z0: number, x1: number, z1: number): Building => ({
  id, h: 12, p: [x0, z0, x1, z0, x1, z1, x0, z1],
});

const address = (id: number, x: number, z: number, housenumber: string, street: string, entrance?: string): Entry => {
  const [lat, lon] = toLatLon(x, z);
  return {
    type: 'node',
    id,
    lat,
    lon,
    tags: { 'addr:housenumber': housenumber, 'addr:street': street, ...(entrance ? { entrance } : {}) },
  };
};

describe('houseNumbers: domovní čísla z OSM', () => {
  it('čte dvojici čp./čo. bez ohledu na velikost písmen a mezery', () => {
    expect(parseHouseNumbers({ 'addr:housenumber': '120/12A' })).toEqual({ red: '120', blue: '12a' });
    expect(parseHouseNumbers({ 'addr:housenumber': ' 5 / 3b ' })).toEqual({ red: '5', blue: '3b' });
    expect(parseHouseNumbers({
      'addr:housenumber': '99/8',
      'addr:conscriptionnumber': '120',
      'addr:streetnumber': '3A',
    })).toEqual({ red: '120', blue: '3a' });
  });

  it('samotné číslo v ulici nezařadí a bez ulice je vezme jen z addr:place', () => {
    expect(parseHouseNumbers({ 'addr:place': 'Testov', 'addr:housenumber': '120' })).toEqual({ red: '120', blue: '' });
    expect(parseHouseNumbers({ 'addr:street': 'Testovací', 'addr:housenumber': '120' })).toBeNull();
    expect(parseHouseNumbers({ 'addr:street': 'Testovací', 'addr:housenumber': '120a' })).toEqual({ red: '', blue: '120a' });
    expect(parseHouseNumbers({ 'addr:street': 'Testovací', 'addr:housenumber': '1;2' })).toBeNull();
    expect(parseHouseNumbers({ 'addr:housenumber': '0/1' })).toBeNull();
    expect(parseHouseNumbers({})).toBeNull();
  });

  it('tabulku posune od vchodu doprava z pohledu ulice a u rohu na druhou stranu', () => {
    expect(besideEntrance(0.5, 10, 1)).toBeCloseTo(0.405, 6);
    expect(besideEntrance(0.5, 10, -1)).toBeCloseTo(0.595, 6);
    expect(besideEntrance(0.05, 10, 1)).toBeCloseTo(0.145, 6);
    expect(besideEntrance(0.95, 10, 1)).toBeCloseTo(0.855, 6);
    expect(besideEntrance(0.5, 1.5, 1)).toBeCloseTo((1.5 - 0.23) / 1.5, 6);
  });

  it('vybere uliční hranu podle normály, ne dvorní stěnu', () => {
    const p = [0, 0, 10, 0, 10, 9, 0, 9];
    const north = (x: number, _z: number) => ({ px: x, pz: -3, car: true });
    const south = (x: number, _z: number) => ({ px: x, pz: 12, car: true });
    expect(selectFrontage(p, { x: 5, z: 7 }, north)).toMatchObject({ edge: 0, x: 5, z: 0, street: true });
    expect(selectFrontage(p, { x: 5, z: 7 }, south)).toMatchObject({ edge: 2, x: 5, z: 9, street: true });
  });

  it('odmítne slepou zeď, zakrytý výhled, chybějící ulici a vchod daleko od zdi', () => {
    const p = [0, 0, 10, 0, 10, 9, 0, 9];
    const north = (x: number, _z: number) => ({ px: x, pz: -3, car: true });
    const point = { x: 5, z: 7 };
    expect(selectFrontage(p, point, north, (_x: number, z: number) => z === 0)).toBeNull();
    expect(selectFrontage(p, point, north, () => false, () => false)).toBeNull();
    expect(selectFrontage(p, point, () => null)).toBeNull();
    expect(selectFrontage(p, { x: 4, z: 9, entrance: true }, north)).toBeNull();
    expect(selectFrontage(p, { x: 4, z: 0.4, entrance: true }, north)).toMatchObject({ edge: 0 });
  });

  it('rohový dům dostane čísla na obě uliční strany a duplicitní adresní bod se sloučí', () => {
    const house = box(1, 0, 0, 20, 20);
    const roads: Road[] = [
      { name: 'Severní', p: [-5, -4, 25, -4] },
      { name: 'Východní', p: [24, -5, 24, 25] },
    ];
    const entries: Entry[] = [
      address(1, 10, 10, '10/5', 'Severní'),
      address(2, 10, 10, '10/7', 'Východní'),
      address(3, 10, 10, '10/5', 'Severní'),
    ];
    const got = assignHouseNumbers(entries, [house], roads).get(house);
    expect(got).toHaveLength(2);
    expect(got).toEqual(expect.arrayContaining([
      expect.objectContaining({ red: '10', blue: '5', street: 'Severní', edge: 0 }),
      expect.objectContaining({ red: '10', blue: '7', street: 'Východní', edge: 1 }),
    ]));
  });

  it('nepojmenovaný vchod na hraně přitáhne adresní bod se stejným průčelím k sobě', () => {
    const house = box(1, 0, 0, 20, 20);
    const roads: Road[] = [{ name: 'Severní', p: [-5, -4, 25, -4] }];
    const [lat, lon] = toLatLon(8, 0);
    const door: Entry = { type: 'node', id: 1, lat, lon, tags: { entrance: 'main' } };
    const got = assignHouseNumbers([door, address(2, 12, 8, '10/6', 'Severní')], [house], roads).get(house);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ red: '10', blue: '6', edge: 0, street: 'Severní', namedStreet: true });
    expect(got[0].x).toBeCloseTo(7.05, 2);
    expect(got[0].z).toBeCloseTo(0, 6);
  });

  it('odmítne adresu přes jinou budovu, v průjezdu a u neznámé ulice', () => {
    const house = box(1, 0, 0, 20, 20);
    const road: Road = { name: 'Ulice', p: [-5, -30, 25, -30] };
    const entry = address(1, 10, 0, '10/2', 'Ulice');
    expect(assignHouseNumbers([entry], [house], [road]).has(house)).toBe(true);
    expect(assignHouseNumbers([entry], [house, box(2, 0, -15, 20, -5)], [road]).has(house)).toBe(false);
    expect(assignHouseNumbers([entry], [house], [road, { p: [10, -30, 10, 20], bp: 1 }]).has(house)).toBe(false);
    expect(assignHouseNumbers([{ ...entry, tags: { ...entry.tags, 'addr:street': 'Jiná' } }], [house], [road]).has(house)).toBe(false);
  });

  it('adresa přímo na budově použije její půdorys a střed obrysu', () => {
    const house = box(1, 0, 0, 20, 20);
    const roads: Road[] = [{ name: 'Severní', p: [-5, -4, 25, -4] }];
    const geometry = [[0, 0], [20, 0], [20, 20], [0, 20]].map(([x, z]) => {
      const [lat, lon] = toLatLon(x, z);
      return { lat, lon };
    });
    const way: Entry = {
      type: 'way',
      id: 1,
      geometry,
      tags: { building: 'yes', 'addr:housenumber': '10/9', 'addr:street': 'Severní' },
    };
    const got = assignHouseNumbers([way], [house], roads).get(house);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ red: '10', blue: '9', edge: 0, street: 'Severní' });
    expect(got[0].x).toBeCloseTo(10, 2);
    expect(got[0].z).toBeCloseTo(0, 6);
  });

  it('bez adresních štítků vrátí prázdnou mapu i s pouhým vchodem', () => {
    const house = box(1, 0, 0, 20, 20);
    const roads: Road[] = [{ name: 'Severní', p: [-5, -4, 25, -4] }];
    expect(assignHouseNumbers([], [house], roads).size).toBe(0);
    const door: Entry = { type: 'node', id: 1, lat: 50.087, lon: 14.42, tags: { entrance: 'main' } };
    expect(assignHouseNumbers([door], [house], roads).size).toBe(0);
  });
});
