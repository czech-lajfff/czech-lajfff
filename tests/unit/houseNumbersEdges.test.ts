// Okrajové případy tří nejsložitějších testovaných modulů pipeline: houseNumbers.mjs.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { parseHouseNumbers, besideEntrance, selectFrontage, assignHouseNumbers } from '../../tools/lib/houseNumbers.mjs';
// @ts-expect-error — sdílený JS modul pipeline
import { toLatLon } from '../../tools/lib/proj.mjs';

type Building = { id: number; h: number; p: number[]; holes?: number[][]; minH?: number; t?: string };
type Road = { name?: string; p: number[] };
type Entry = {
  type: 'node' | 'way';
  id: number;
  lat?: number;
  lon?: number;
  tags: Record<string, string | undefined>;
};

const box = (id: number, x0: number, z0: number, x1: number, z1: number): Building => ({
  id, h: 12, p: [x0, z0, x1, z0, x1, z1, x0, z1],
});
const rectPts = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
const address = (id: number, x: number, z: number, number: string, street: string, entrance?: string): Entry => {
  const [lat, lon] = toLatLon(x, z);
  return {
    type: 'node', id, lat, lon,
    tags: { 'addr:housenumber': number, 'addr:street': street, ...(entrance ? { entrance } : {}) },
  };
};
const northRoad = (): Road => ({ name: 'Severní', p: [-5, -4, 45, -4] });
const northStreet = (x: number, _z: number) => ({ px: x, pz: -3, car: true });

describe('houseNumbers: okrajové případy', () => {
  it('parseHouseNumbers zahodí neplatné samostatné složky a neplete si ulici s místem', () => {
    expect(parseHouseNumbers({ 'addr:conscriptionnumber': '12', 'addr:streetnumber': '3a' })).toEqual({ red: '12', blue: '3a' });
    expect(parseHouseNumbers({ 'addr:conscriptionnumber': '0', 'addr:streetnumber': '3a' })).toEqual({ red: '', blue: '3a' });
    expect(parseHouseNumbers({ 'addr:conscriptionnumber': '5', 'addr:streetnumber': '04' })).toEqual({ red: '5', blue: '' });
    expect(parseHouseNumbers({ 'addr:place': 'X', 'addr:street': 'Y', 'addr:housenumber': '12' })).toBeNull();
    expect(parseHouseNumbers({ 'addr:street': 'X', 'addr:housenumber': '012/5' })).toBeNull();
    expect(parseHouseNumbers({ 'addr:housenumber': '12a' })).toBeNull();
  });

  it('besideEntrance zrcadlí stranu u vchodu a u velmi krátké hrany drží okraj', () => {
    expect(besideEntrance(0.05, 10, -1)).toBeCloseTo(0.145, 6);
    expect(besideEntrance(0.5, 10, -1)).toBeCloseTo(0.595, 6);
    expect(besideEntrance(0.12, 10, 1)).toBeCloseTo(0.025, 6);
    expect(besideEntrance(0.117, 10, 1)).toBeCloseTo((1.17 + 0.95) / 10, 6);
    expect(besideEntrance(0.5, 1.5, -1)).toBeCloseTo(0.23 / 1.5, 6);
  });

  it('selectFrontage zvládne obrácený směr ringu a přeskočí hrany kratší než 1,5 m', () => {
    const clockwise = [0, 0, 0, 9, 10, 9, 10, 0];
    expect(selectFrontage(clockwise, { x: 5, z: 7 }, northStreet)).toMatchObject({ edge: 3, x: 5, z: 0 });
    expect(selectFrontage([0, 0, 1, 0, 1, 1, 0, 1], { x: 0.5, z: 0.5 }, northStreet)).toBeNull();
  });

  it('selectFrontage drží okraj 0,23 m a předává clear bod 5 cm před fasádou', () => {
    const p = [0, 0, 10, 0, 10, 9, 0, 9];
    const edge = selectFrontage(p, { x: -5, z: 1 }, northStreet);
    expect(edge).toMatchObject({ edge: 0, z: 0 });
    expect(edge.x).toBeCloseTo(0.23, 6);
    expect(edge.u).toBeCloseTo(0.023, 6);

    const seen: number[][] = [];
    const result = selectFrontage(p, { x: 5, z: 7 }, northStreet, () => false, (x: number, z: number, rx: number, rz: number) => {
      seen.push([x, z, rx, rz]);
      return true;
    });
    expect(result).toMatchObject({ edge: 0, x: 5, z: 0 });
    expect(seen).toHaveLength(1);
    expect(seen[0][0]).toBeCloseTo(5, 6);
    expect(seen[0][1]).toBeCloseTo(-0.05, 6);
    expect(seen[0][2]).toBeCloseTo(5, 6);
    expect(seen[0][3]).toBeCloseTo(-3, 6);
  });

  it('adresa v díře obrysu, v budově s minH, v nízké budově ani na hradbě se nepřiřadí', () => {
    const road = northRoad();
    const holeEntry = address(1, 20, 20, '10/1', 'Severní');
    const withHole = box(1, 0, 0, 40, 40);
    withHole.holes = [rectPts(15, 15, 25, 25)];
    expect(assignHouseNumbers([holeEntry], [withHole], [road]).has(withHole)).toBe(false);
    const solid = box(1, 0, 0, 40, 40);
    expect(assignHouseNumbers([holeEntry], [solid], [road]).has(solid)).toBe(true);

    const entry = address(2, 10, 10, '10/2', 'Severní');
    const raised = { ...box(3, 0, 0, 20, 20), minH: 5 };
    expect(assignHouseNumbers([entry], [raised], [road]).size).toBe(0);
    const low = { ...box(4, 0, 0, 20, 20), h: 2.4 };
    expect(assignHouseNumbers([entry], [low], [road]).size).toBe(0);
    const wall = { ...box(5, 0, 0, 20, 20), t: 'city_wall' };
    expect(assignHouseNumbers([entry], [wall], [road]).size).toBe(0);
  });

  it('neužitečná hodnota entrance nezvýhodní vchod, hlavní vchod musí být u zdi', () => {
    const road = northRoad();
    const houseA = box(1, 0, 0, 20, 20);
    const exitEntry = address(1, 12, 8, '10/2', 'Severní', 'exit');
    const got = assignHouseNumbers([exitEntry], [houseA], [road]).get(houseA);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ blue: '2', edge: 0 });
    expect(got[0].x).toBeCloseTo(12, 4);

    const houseB = box(1, 0, 0, 20, 20);
    const mainEntry = address(2, 12, 8, '10/3', 'Severní', 'main');
    expect(assignHouseNumbers([mainEntry], [houseB], [road]).has(houseB)).toBe(false);
  });

  it('dvě čísla blíž než 0,35 m od sebe na tématé hraně nevrství', () => {
    const house = box(1, 0, 0, 20, 20);
    const entries = [
      address(1, 5, 5, '10/1', 'Severní'),
      address(2, 5.1, 5.2, '10/2', 'Severní'),
    ];
    const got = assignHouseNumbers(entries, [house], [northRoad()]).get(house);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ red: '10', blue: '1' });
  });

  it('adresní bod mimo městský výřez předaný callbackem inside se vynechá', () => {
    const house = box(1, 0, 0, 20, 20);
    const entry = address(1, 10, 10, '10/1', 'Severní');
    const road = northRoad();
    expect(assignHouseNumbers([entry], [house], [road], () => false).size).toBe(0);
    expect(assignHouseNumbers([entry], [house], [road], () => true).has(house)).toBe(true);
  });
});
