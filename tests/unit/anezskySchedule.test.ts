import { describe, expect, it } from 'vitest';
import { anezskyHours } from '../../src/attractions/anezskySchedule';

describe('Anežský klášter opening hours', () => {
  it('is open Tuesday to Sunday and closed on Mondays', () => {
    expect(anezskyHours({ y: 2026, m: 6, d: 16, wd: 2 })).toEqual({ open: 10, close: 18 });
    expect(anezskyHours({ y: 2026, m: 6, d: 15, wd: 1 })).toBeNull();
    expect(anezskyHours({ y: 2026, m: 6, d: 14, wd: 0 })).toEqual({ open: 10, close: 18 });
  });

  it('uses the published 2026 holiday schedule, including shortened New Year’s Eve', () => {
    expect(anezskyHours({ y: 2026, m: 4, d: 3, wd: 5 })).toEqual({ open: 10, close: 18 });
    expect(anezskyHours({ y: 2026, m: 4, d: 6, wd: 1 })).toBeNull();
    expect(anezskyHours({ y: 2026, m: 12, d: 26, wd: 6 })).toEqual({ open: 10, close: 18 });
    expect(anezskyHours({ y: 2026, m: 12, d: 31, wd: 4 })).toEqual({ open: 10, close: 16 });
    expect(anezskyHours({ y: 2027, m: 1, d: 1, wd: 5 })).toBeNull();
  });
});
