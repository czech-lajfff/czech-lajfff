import { describe, expect, it } from 'vitest';
import { municipalStatus } from './municipalSchedule';

const status = (d: number, h: number, m = 0, s = 0) =>
  municipalStatus({ y: 2026, m: 12, d }, h * 3600 + m * 60 + s, true);
describe('Pokladna Obecního domu', () => {
  it('otevírá v 10 a v 19 už neprodává, i o víkendu', () => {
    expect(status(12, 9, 59, 59).desk).toBe(false);
    expect(status(12, 10).desk).toBe(true);
    expect(status(12, 18, 59, 59).desk).toBe(true);
    expect(status(12, 19).desk).toBe(false);
  });
  it('vybírá nejbližší skutečný termín, který se den ode dne mění', () => {
    expect(status(10, 13).next).toEqual([795, 'en']);
    expect(status(11, 13, 0, 1)).toMatchObject({ next: [840, 'en'] });
    expect(status(11, 14, 50)).toMatchObject({ next: [900, 'cs'] });
    expect(status(11, 16, 1).next).toBeUndefined();
  });
  it('nezaměňuje otevřenou pokladnu, den bez termínů a chybějící údaje', () => {
    expect(status(15, 13)).toMatchObject({ desk: true, source: 'snapshot' });
    expect(status(24, 13)).toMatchObject({ desk: true, source: 'unknown' });
    expect(municipalStatus({ y: 2027, m: 6, d: 1 }, 14 * 3600, false))
      .toMatchObject({ next: [840, 'cs'], source: 'model' });
  });
});
