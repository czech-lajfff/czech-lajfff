import { describe, expect, it } from 'vitest';
import { nearestRoyalRouteSegment, ROYAL_ROUTE_STOP_IDS, taxiTourStopCount } from './taxiRoutes';

describe('pražské vyhlídkové taxi', () => {
  it('postupně odemyká delší souvislé úseky Královské cesty', () => {
    expect(ROYAL_ROUTE_STOP_IDS).toEqual(['prasna', 'orloj', 'karluv-most', 'mm-vez']);
    expect([1, 2, 3, 4].map(taxiTourStopCount)).toEqual([2, 3, 4, 4]);
  });

  it('vybere nejbližší začátek, ale zachová pořadí zastávek', () => {
    const route = [
      { id: 'prasna', x: 0, z: 0 }, { id: 'orloj', x: 10, z: 0 },
      { id: 'most', x: 20, z: 0 }, { id: 'vez', x: 30, z: 0 },
    ];
    expect(nearestRoyalRouteSegment({ x: 19, z: 0 }, route, 2).map(p => p.id)).toEqual(['most', 'vez']);
    expect(nearestRoyalRouteSegment({ x: 19, z: 0 }, route, 3).map(p => p.id)).toEqual(['orloj', 'most', 'vez']);
  });

  it('nepřeskakuje chybějící památku a odmítne neplatnou délku', () => {
    const route = [
      { id: 'prasna', x: 0, z: 0 }, null,
      { id: 'most', x: 20, z: 0 }, { id: 'vez', x: 30, z: 0 },
    ];
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, route, 2).map(p => p.id)).toEqual(['most', 'vez']);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, route, 3)).toEqual([]);
    expect(nearestRoyalRouteSegment({ x: 0, z: 0 }, route, 1)).toEqual([]);
  });
});
