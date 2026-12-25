import { describe, expect, it } from 'vitest';
import { hotelRoomPlan } from '../../src/interiors/hotelRoomPlan';

describe('půdorys hotelového pokoje', () => {
  it('s vyšší třídou roste plocha a přibývá vybavení', () => {
    const two = hotelRoomPlan(2), three = hotelRoomPlan(3), four = hotelRoomPlan(4), five = hotelRoomPlan(5);
    [two, three, four, five].forEach((plan, i) => expect(plan.width * plan.depth).toBeCloseTo([28.08, 33.64, 40.92, 57.6][i], 5));
    expect(two.desk).toBe(false);
    expect(three.desk).toBe(true);
    expect(four).toMatchObject({ minibar: true, lounge: 'armchair' });
    expect(five).toMatchObject({ bedWidth: 2, minibar: true, doubleVanity: true, lounge: 'sofa' });
  });
});
