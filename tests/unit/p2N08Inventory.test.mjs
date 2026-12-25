import { describe, expect, it } from 'vitest';
import {
  benefitPerCost, envelopeCenter, MAX_CAMERA_TRIANGLES, MAX_OBJECTS, MAX_SECTION_GZIP,
  MAX_TILE_GZIP, pointInDistrict, pointInRing, rankByBenefit, SECTION, SLOT_START, slotForIndex, TILE,
} from '../../tools/ipr-3d/p2-n08-rules.mjs';

describe('inventura N08 Praha 2', () => {
  it('omezuje výběr na dlaždici 1/4, oddíl p2-08 a sloty 5896–6023', () => {
    expect(TILE).toEqual([1, 4]);
    expect(SECTION).toBe('p2-08');
    expect(SLOT_START).toBe(5896);
    expect(MAX_OBJECTS).toBe(128);
    expect(slotForIndex(0)).toBe(5896);
    expect(slotForIndex(127)).toBe(6023);
    expect(() => slotForIndex(128)).toThrow();
    expect(MAX_TILE_GZIP).toBe(16 * 1024);
    expect(MAX_SECTION_GZIP).toBe(48 * 1024);
    expect(MAX_CAMERA_TRIANGLES).toBe(2000);
  });

  it('používá střed obálky půdorysu, nikoli těžiště polygonu', () => {
    expect(envelopeCenter([10, 20, 30, 20, 30, 50, 12, 50])).toEqual([20, 35]);
    expect(() => envelopeCenter([1, 2])).toThrow();
  });

  it('zahrnuje hranici MČ a vylučuje díry polygonu', () => {
    const geometry = { type: 'Polygon', coordinates: [
      [[0,0],[10,0],[10,10],[0,10],[0,0]],
      [[4,4],[6,4],[6,6],[4,6],[4,4]],
    ] };
    expect(pointInRing([0, 5], geometry.coordinates[0])).toBe(true);
    expect(pointInDistrict([2, 2], geometry)).toBe(true);
    expect(pointInDistrict([5, 5], geometry)).toBe(false);
    expect(pointInDistrict([12, 2], geometry)).toBe(false);
  });

  it('řadí pokrytou plochu podle normalizované ceny a stabilního pořadí', () => {
    const rows = [
      { osmId: 2, areaM2: 100, gzipBytes: MAX_TILE_GZIP / 2, cameraTriangles: MAX_CAMERA_TRIANGLES / 2 },
      { osmId: 1, areaM2: 40, gzipBytes: 1024, cameraTriangles: 20 },
    ].map(row => ({ ...row, benefitPerCost: benefitPerCost(row) }));
    expect(rankByBenefit(rows).map(row => row.osmId)).toEqual([1, 2]);
    expect(benefitPerCost({ areaM2: 0, gzipBytes: 0, cameraTriangles: 0 })).toBe(0);
    expect(() => benefitPerCost({ areaM2: -1, gzipBytes: 0, cameraTriangles: 0 })).toThrow();
  });
});
