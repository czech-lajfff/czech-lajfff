import { describe, expect, it } from 'vitest';
import { canPassWasteTruck, wastePassDistance, WASTE_PASS_SPEED } from '../../src/roads/trafficLogic';

describe('bezpečné objetí stojícího svozového vozu', () => {
  const conditions = { gap: 8, carLength: 4.5, truckLength: 8.2, passSpeed: WASTE_PASS_SPEED,
    carWidth: 1.8, truckWidth: 2.5, carSide: -1.6, truckSide: 1.6,
    roadAhead: 80, roadWidth: 6.5, lanesPerDirection: 1, oneWay: false, tramTrack: false, bridge: false,
    stopDistance: Infinity, crossingDistance: Infinity, oncoming: [{ distance: 80, speed: 5 }] };

  it('počítá délku celé objížďky včetně rezervy a při volném protisměru ji povolí', () => {
    expect(wastePassDistance(8, 4.5, 8.2)).toBe(26.7);
    expect(canPassWasteTruck(conditions)).toBe(true);
  });

  it('čeká na blížící se vozidlo a nepřejíždí u krátkého rozhledu, tramvajových kolejí ani mostu', () => {
    expect(canPassWasteTruck({ ...conditions, oncoming: [{ distance: 40, speed: 8 }] })).toBe(false);
    expect(canPassWasteTruck({ ...conditions, roadAhead: 25 })).toBe(false);
    expect(canPassWasteTruck({ ...conditions, tramTrack: true })).toBe(false);
    expect(canPassWasteTruck({ ...conditions, bridge: true })).toBe(false);
    expect(canPassWasteTruck({ ...conditions, lanesPerDirection: 2 })).toBe(false);
    expect(canPassWasteTruck({ ...conditions, truckSide: 0 })).toBe(false);
  });
});
