import { describe, expect, it } from 'vitest';
import { planetSky } from '../../src/attractions/ephemeris';
import { venueStatus } from '../../src/attractions/calendar';

describe('Štefánikova hvězdárna', () => {
  it('respektuje přestávku, neděli bez večerního vstupu i letní pondělí', () => {
    const open = (m: number, d: number, h: number) => venueStatus('observatory', {y:2026,m,d}, h).open;
    expect([18.99, 19, 20.99, 21, 22.99, 23].map(h => open(6,1,h))).toEqual([true,false,false,true,true,false]);
    expect(open(3,8,21)).toBe(false);
    expect(open(3,7,21)).toBe(true);
    expect(open(1,5,19)).toBe(false);
    expect(open(12,24,19)).toBe(false);
  });

  // JPL Horizons, OBSERVER, 2026-12-29 18:00 UTC, coord@399,
  // SITE_COORD=14.3979,50.0813,0.32; QUANTITIES=4 (azimut a geometrická výška).
  it('všech sedm směrů nad i pod obzorem odpovídá Horizons do 1°', () => {
    const ref = [[264.648,-28.647],[318.340,-48.446],[42.315,-19.607],[52.769,-11.065],
      [198.335,39.484],[120.943,48.072],[205.784,36.378]];
    planetSky(Date.UTC(2026,11,29,18)).forEach(({azimuth,elevation}, i) => {
      expect(Math.abs(azimuth-ref[i][0])).toBeLessThan(1);
      expect(Math.abs(elevation-ref[i][1])).toBeLessThan(1);
    });
  });
});
