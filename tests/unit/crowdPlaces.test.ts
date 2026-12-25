import { describe, expect, it } from 'vitest';
import { CrowdPlaces, crowdSpots, nameBoost, roadCrowdWeight, spotBoost, ROYAL_BOOST, BUSY_BOOST, METRO_SPOT, TRAM_SPOT } from '../../src/city/crowdPlaces';
import type { MetroStation, TransitRoute } from '../../src/data/types';

describe('hustota chodců podle místa', () => {
  it('Královská cesta a rušné ulice jen v historickém jádru', () => {
    expect(nameBoost('Karlova', true)).toBe(ROYAL_BOOST);
    expect(nameBoost('Nerudova', true)).toBe(ROYAL_BOOST);
    expect(nameBoost('Na Příkopě', true)).toBe(BUSY_BOOST);
    expect(nameBoost('Karlova', false)).toBe(1);
    expect(nameBoost('Mánesova', true)).toBe(1);
    expect(nameBoost(undefined, true)).toBe(1);
  });

  it('uses the pedestrian street weight for commercial frontages', () => {
    const places = new CrowdPlaces([{ x: 0, z: 0, ...TRAM_SPOT }]);
    expect(roadCrowdWeight('Mánesova', false, [-20, 0, 20, 0], places)).toBeCloseTo(TRAM_SPOT.boost);
    expect(roadCrowdWeight('Na Příkopě', true, [200, 200, 250, 200], places)).toBe(BUSY_BOOST);
    expect(roadCrowdWeight('Mánesova', false, [100, 100, 150, 100], places)).toBe(1);
  });

  it('násobek u místa klesá k okraji dosahu', () => {
    const s = { x: 0, z: 0, boost: 2, r: 40 };
    expect(spotBoost(s, 0)).toBe(2);
    expect(spotBoost(s, 20)).toBeCloseTo(1.5);
    expect(spotBoost(s, 40)).toBe(1);
    expect(spotBoost(s, 90)).toBe(1);
  });

  it('místa ze vstupů metra a zastávek, sdílená zastávka jednou', () => {
    const st = { id: 'a', name: 'Můstek', lines: ['A'], x: 0, z: 0, order: {}, entrances: [{ x: 10, z: 0 }, { x: -10, z: 0 }] } as MetroStation;
    const stop = (x: number) => ({ id: String(x), name: 'Z', s: 0, x, z: 300 });
    const tram = (id: string) => ({ id, short: id, long: '', mode: 'tram', color: '', textColor: '', variants: [{ stops: [stop(0), stop(400)] }] }) as unknown as TransitRoute;
    const metro = { id: 'm', short: 'A', long: '', mode: 'metro', color: '', textColor: '', variants: [{ stops: [stop(900)] }] } as unknown as TransitRoute;
    const spots = crowdSpots([st], [tram('9'), tram('22'), metro]);
    expect(spots.length).toBe(4);
    const cp = new CrowdPlaces(spots);
    expect(cp.at(10, 0)).toBeCloseTo(METRO_SPOT.boost);
    expect(cp.at(0, 300)).toBeCloseTo(TRAM_SPOT.boost);
    expect(cp.at(900, 300)).toBe(1);
    expect(cp.at(200, 150)).toBe(1);
    // ulice, která jen prochází kolem zastávky, dostane násobek podle nejbližšího místa
    expect(cp.along([-100, 300, 100, 300])).toBeCloseTo(TRAM_SPOT.boost);
    expect(cp.along([-100, 200, 100, 200])).toBe(1);
  });
});
