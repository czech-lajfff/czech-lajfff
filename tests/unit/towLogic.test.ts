import { describe, expect, it } from 'vitest';
import {
  deliveryZone, dist, readTowSave, signedAngle, towMission, TOW_DEPOT, TOW_HEADING, TOW_ID, TOW_LIMIT, TOW_UNLOAD,
} from '../../src/missions/towLogic';

describe('towLogic úhly a doručovací zóna', () => {
  it('signedAngle nechává úhly uvnitř rozsahu beze změny', () => {
    expect(signedAngle(0)).toBe(0);
    expect(signedAngle(Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(signedAngle(-Math.PI / 4)).toBeCloseTo(-Math.PI / 4, 12);
    expect(signedAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
  });

  it('signedAngle přehozené úhly přes ±π překlopí na opačnou stranu', () => {
    expect(signedAngle(4)).toBeCloseTo(4 - 2 * Math.PI, 12);
    expect(signedAngle(-4)).toBeCloseTo(2 * Math.PI - 4, 12);
    expect(signedAngle(2 * Math.PI)).toBeCloseTo(0, 12);
    expect(Math.abs(signedAngle(3 * Math.PI))).toBeCloseTo(Math.PI, 12);
    expect(signedAngle(5 * Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
  });

  it('signedAngle z neplatného vstupu dává NaN, výsledek nikdy nepřekročí π', () => {
    expect(signedAngle(Number.NaN)).toBeNaN();
    expect(signedAngle(Number.POSITIVE_INFINITY)).toBeNaN();
    for (const r of [-100, -7.3, -3.2, 3.2, 7.3, 100, 12345.678]) {
      const a = signedAngle(r);
      expect(a).toBeGreaterThanOrEqual(-Math.PI);
      expect(a).toBeLessThanOrEqual(Math.PI);
    }
  });

  it('deliveryZone leží svým středem v depu a má poloměr 11 m', () => {
    expect(dist(deliveryZone, TOW_DEPOT)).toBe(0);
    expect(deliveryZone.radius).toBe(11);
    expect(TOW_HEADING).toBe(-1.55);
  });

  it('mise odtahu používá doručovací zónu depa jako druhý cíl a limit TOW_LIMIT', () => {
    const target = { ...TOW_DEPOT, heading: TOW_HEADING, approach: TOW_DEPOT };
    const mission = towMission(target);
    expect(mission.id).toBe(TOW_ID);
    expect(mission.limit).toBe(TOW_LIMIT);
    expect(mission.limit).toBe(12 * 60);
    const delivery = mission.objectives[1];
    expect(delivery.kind).toBe('interactHold');
    if (delivery.kind !== 'interactHold') return;
    expect(delivery.at).toEqual(deliveryZone);
    expect(delivery.seconds).toBe(TOW_UNLOAD);
  });

  it('readTowSave přijme hodiny přesně na limitu a hodinu nad limitem jako neplatnou zakázku odmítne', () => {
    const truck = { ...TOW_DEPOT, heading: Math.PI / 2 };
    const target = { x: truck.x - 9.5, z: truck.z + 3.6, heading: truck.heading, approach: TOW_DEPOT };
    const atLimit = readTowSave({ v: 1, job: { step: 1, target, truck, clock: TOW_LIMIT, roughEvents: 1, damage: 0 } });
    expect(atLimit.job?.clock).toBe(TOW_LIMIT);
    const over = readTowSave({ v: 1, job: { step: 1, target, truck, clock: TOW_LIMIT + 1, roughEvents: 1, damage: 0 } });
    expect(over.job).toBeUndefined();
    expect(over).toEqual({ v: 1, completed: 0 });
  });
});
