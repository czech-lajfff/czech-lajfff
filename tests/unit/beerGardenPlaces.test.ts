import { describe, expect, it } from 'vitest';
import { BEER_GARDENS, beerTerraceAt } from '../../src/city/beerGardenPlaces';
import { toLocal } from '../../src/geo/proj';

// Střed původní OSM terasy v Riegrových sadech (stejné souřadnice jako počátek zahrádky).
const [cx, cz] = toLocal(50.08049, 14.44264);

describe('beerGardenPlaces beerTerraceAt', () => {
  it('střed a všechny čtyři rohy obdélníku terasy patří riegrovy zahrádce', () => {
    expect(beerTerraceAt(cx, cz)).toBe('riegrovy');
    expect(beerTerraceAt(cx - 25, cz - 15)).toBe('riegrovy');
    expect(beerTerraceAt(cx + 4, cz + 5)).toBe('riegrovy');
    expect(beerTerraceAt(cx - 25, cz + 5)).toBe('riegrovy');
    expect(beerTerraceAt(cx + 4, cz - 15)).toBe('riegrovy');
  });

  it('těsně za východní a západní hranicí už terasa neplatí', () => {
    expect(beerTerraceAt(cx - 25.001, cz)).toBeUndefined();
    expect(beerTerraceAt(cx + 4.001, cz)).toBeUndefined();
  });

  it('těsně za severní a jižní hranicí už terasa neplatí', () => {
    expect(beerTerraceAt(cx, cz - 15.001)).toBeUndefined();
    expect(beerTerraceAt(cx, cz + 5.001)).toBeUndefined();
  });

  it('vzdálená místa včetně Letenských sadů nejsou riegrovskou terasou', () => {
    const [lx, lz] = toLocal(50.09618, 14.42530);
    expect(beerTerraceAt(lx, lz)).toBeUndefined();
    expect(beerTerraceAt(0, 0)).toBeUndefined();
  });

  it('žádný generovaný stánek ani stůl obou zahrádek neleží uvnitř původní OSM terasy', () => {
    expect(BEER_GARDENS.map(g => g.id)).toEqual(['letna', 'riegrovy']);
    for (const garden of BEER_GARDENS) {
      expect(beerTerraceAt(garden.stall.x, garden.stall.z)).toBeUndefined();
      for (const table of garden.tables) {
        expect(beerTerraceAt(table.x, table.z)).toBeUndefined();
      }
    }
  });
});
