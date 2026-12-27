import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { arrivalSeconds, DWELL, type CarKind } from '../../src/transit/transitMotion';

const line = { track: new Polyline([0, 0, 0, 600]), stopS: [0, 300, 600] };

it.each(Object.keys(DWELL) as CarKind[])('%s: jen zbytek pobytu a stání mezi výchozí a cílovou zastávkou', kind => {
  const car = { line, kind, next: 1, s: 0, dwell: 0 };
  const leg = arrivalSeconds(car, 1);
  expect(arrivalSeconds({ ...car, dwell: 7 }, 2)).toBeCloseTo(7 + 2 * leg + DWELL[kind]);
  expect(arrivalSeconds({ ...car, dwell: -0.02 }, 1)).toBe(leg);
  expect(arrivalSeconds({ ...car, s: 300 }, 1)).toBe(0);
  expect(arrivalSeconds(car, 0)).toBe(Infinity);
  expect(arrivalSeconds(car, 3)).toBe(Infinity);
});

it('ani krátký úsek nebo téměř dosažená zastávka nezvyšují čas do příjezdu', () => {
  const car = { line, kind: 'tram' as const, next: 1, s: 0, dwell: 0 };
  let before = Infinity;
  for (let s = 0; s <= 300; s++) {
    const eta = arrivalSeconds({ ...car, s }, 2);
    expect(eta).toBeLessThan(before);
    before = eta;
  }
  expect(arrivalSeconds({ ...car, next: 2, s: 300, dwell: DWELL.tram }, 2)).toBeCloseTo(before);
});
