import { describe, expect, it } from 'vitest';
import { benefitPerCost, envelopeCenter, n09Slot, pointInDistrict, pointInRing, rankByBenefit } from '../../tools/ipr-3d/p2-n09-rules.mjs';

describe('N09 Praha 2: rozsah, sloty a pořadí podle ceny', () => {
  it('počítá střed obálky půdorysu a odmítá neplatný obrys', () => {
    expect(envelopeCenter([10, 20, 30, 20, 30, 50, 12, 50])).toEqual([20, 35]);
    expect(() => envelopeCenter([1, 2])).toThrow();
  });

  it('zahrnuje hranici MČ, ale vylučuje díry v polygonu', () => {
    const geometry = { type: 'Polygon', coordinates: [
      [[0,0],[10,0],[10,10],[0,10],[0,0]],
      [[4,4],[6,4],[6,6],[4,6],[4,4]],
    ] };
    expect(pointInRing([0, 5], geometry.coordinates[0])).toBe(true);
    expect(pointInDistrict([2, 2], geometry)).toBe(true);
    expect(pointInDistrict([5, 5], geometry)).toBe(false);
    expect(pointInDistrict([12, 2], geometry)).toBe(false);
  });

  it('přiděluje právě blok 6024–6151 a nedovolí slot navíc', () => {
    expect(n09Slot(0)).toBe(6024);
    expect(n09Slot(127)).toBe(6151);
    expect(() => n09Slot(128)).toThrow();
    expect(() => n09Slot(-1)).toThrow();
  });

  it('řadí plochu podle normalizované ceny BIN, trojúhelníků a slotu', () => {
    const rows = [
      { osmId: 2, areaM2: 100, gzipBytes: 8192, cameraTriangles: 1000 },
      { osmId: 1, areaM2: 40, gzipBytes: 1024, cameraTriangles: 20 },
    ].map(row => ({ ...row, benefitPerCost: benefitPerCost(row) }));
    expect(rankByBenefit(rows).map(r => r.osmId)).toEqual([1, 2]);
    expect(benefitPerCost({ areaM2: 0, gzipBytes: 0, cameraTriangles: 0 })).toBe(0);
  });
});
