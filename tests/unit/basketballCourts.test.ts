import { describe, expect, it } from 'vitest';
import data from '../../src/data/basketballCourts.json';
import { hasPublicBasketballAccess } from '../../src/data/basketballCourts';

describe('veřejná basketbalová hřiště z OSM', () => {
  it('povolí jen jednoznačně označená hřiště ze stejného snapshotu jako world/', () => {
    expect(data.snapshot).toBe('2026-12-01T00:00:00Z');
    expect(data.publicAccess.every(c => c.access === 'yes' && /^way\/\d+$/.test(c.osm))).toBe(true);
    expect(new Set(data.publicAccess.map(c => c.osm)).size).toBe(data.publicAccess.length);
    expect(hasPublicBasketballAccess(433244966)).toBe(true);
    expect(hasPublicBasketballAccess(34167290)).toBe(true);
    expect(hasPublicBasketballAccess(999999999)).toBe(false);
    expect(hasPublicBasketballAccess(NaN)).toBe(false);
  });
});
