import { describe, expect, it } from 'vitest';
import { nearestRoyalRouteSegment, ROYAL_ROUTE_STOP_IDS, taxiTourStopCount } from '../../src/activities/taxiRoutes';

const pt = (id: string, x: number, z = 0) => ({ id, x, z });
const a = pt('a', 0), b = pt('b', 10), c = pt('c', 20), d = pt('d', 30);
const route = [a, b, c, d];

describe('taxiRoutes', () => {
  it('počet zastávek roste s hodností a je omezený délkou Královské cesty', () => {
    expect([...ROYAL_ROUTE_STOP_IDS]).toEqual(['prasna', 'orloj', 'karluv-most', 'mm-vez']);
    expect(taxiTourStopCount(0)).toBe(2);
    expect(taxiTourStopCount(1)).toBe(2);
    expect(taxiTourStopCount(2)).toBe(3);
    expect(taxiTourStopCount(3)).toBe(4);
    expect(taxiTourStopCount(10)).toBe(4);
    expect(taxiTourStopCount(-5)).toBe(2);
  });

  it('zlomková hodnost se zaokrouhlí dolů a neplatná hodnost dá výchozí dvě zastávky', () => {
    expect(taxiTourStopCount(2.9)).toBe(3);
    expect(taxiTourStopCount(1.2)).toBe(2);
    expect(taxiTourStopCount(Number.NaN)).toBe(2);
    expect(taxiTourStopCount(Number.POSITIVE_INFINITY)).toBe(2);
    expect(taxiTourStopCount(Number.NEGATIVE_INFINITY)).toBe(2);
  });

  it('vybere souvislý úsek, jehož první bod je nejblíže hráči', () => {
    expect(nearestRoyalRouteSegment({ x: 19, z: 0 }, route, 2)).toEqual([c, d]);
    expect(nearestRoyalRouteSegment({ x: -100, z: 0 }, route, 3)).toEqual([a, b, c]);
    expect(nearestRoyalRouteSegment({ x: 1000, z: 0 }, route, 4)).toEqual(route);
  });

  it('rozhoduje vzdálenost prvního bodu úseku, ne nejbližší bod uvnitř něj', () => {
    // Poslední bod trasy nemůže úsek začínat, takže úsek končící přesně u hráče prohraje.
    const near = pt('near', 0), far = pt('far', 20), mid = pt('mid', 21);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, [far, mid, near], 2)).toEqual([far, mid]);
  });

  it('při shodné vzdálenosti prvních bodů vyhrává dřívější úsek a trasu nemění', () => {
    const before = [...route];
    expect(nearestRoyalRouteSegment({ x: 5, z: 0 }, route, 2)).toEqual([a, b]);
    expect(route).toEqual(before);
    const whole = nearestRoyalRouteSegment({ x: 0, z: 0 }, route, 4);
    expect(whole).not.toBe(route);
  });

  it('úseky s chybějícím bodem přeskakuje, i kdyby začínaly nejblíže', () => {
    const withHole: (typeof a | null)[] = [a, null, c, d];
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, withHole, 2)).toEqual([c, d]);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, [a, null, b], 2)).toEqual([]);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, [null, null], 2)).toEqual([]);
  });

  it('neplatný počet zastávek vrací prázdný úsek', () => {
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, route, 1)).toEqual([]);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, route, 5)).toEqual([]);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, route, 2.5)).toEqual([]);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, route, Number.NaN)).toEqual([]);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, [], 2)).toEqual([]);
  });

  it('vzdálenost počítá i se souřadnicí z', () => {
    const north = pt('north', 10, -40), east = pt('east', 11, 0), afterNorth = pt('after-north', 12, -40);
    expect(nearestRoyalRouteSegment({ x: 10, z: -39 }, [east, north, afterNorth], 2)).toEqual([north, afterNorth]);
  });
});
