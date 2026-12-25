import { describe, expect, it } from 'vitest';
import {
  consumeFireWater,
  FIRE_NOZZLE_FLOW_LPS,
  FIRE_TANK_CAPACITY_L,
  HYDRANT_REFILL_FLOW_LPS,
  refillFireWater,
} from './fireWater';

describe('zásoba vody hasičské cisterny', () => {
  it('odečítá vodu i při minutí a nikdy nevytvoří zápornou zásobu', () => {
    expect(consumeFireWater(100, 1)).toBeCloseTo(100 - FIRE_NOZZLE_FLOW_LPS);
    expect(consumeFireWater(1, 10)).toBe(0);
    expect(consumeFireWater(-1, 1)).toBe(0);
  });

  it('plní jen připojená cisterna a zásobu omezí kapacitou nádrže', () => {
    expect(refillFireWater(0, 1)).toBe(HYDRANT_REFILL_FLOW_LPS);
    expect(refillFireWater(FIRE_TANK_CAPACITY_L - 10, 1)).toBe(FIRE_TANK_CAPACITY_L);
    expect(refillFireWater(FIRE_TANK_CAPACITY_L, 10)).toBe(FIRE_TANK_CAPACITY_L);
    expect(refillFireWater(100, -1)).toBe(100);
  });

  it('udrží modelované průtoky vázané na čas', () => {
    expect(consumeFireWater(FIRE_TANK_CAPACITY_L, 960)).toBe(0);
    expect(refillFireWater(0, 160)).toBe(FIRE_TANK_CAPACITY_L);
  });
});
