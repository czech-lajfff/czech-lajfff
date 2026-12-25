import { describe, expect, it } from 'vitest';
import { duration, remainingShift, readShift, settlement } from '../../src/activities/jobs/shift';

describe('pěší brigády', () => {
  it.each([['leaflets', 200, 3], ['upkeep', 160, 4], ['windows', 140, 4], ['stall', 150, 4.5]] as const)('účtuje %s po hodinách do konce směny', (job, rate, hours) => {
    expect(duration(job)).toBe(hours * 3600);
    expect(settlement({ job, elapsed: 900, done: 2 })).toEqual({ amount: Math.round(rate / 4), coverage: 50 });
    expect(settlement({ job, elapsed: 86400, done: 4 })).toEqual({ amount: rate * hours, coverage: 100 });
    expect(settlement({ job, elapsed: 900, done: 0 }).amount).toBe(0);
  });
  it('obnoví pouze rozpracovanou směnu', () => {
    const s = { job: 'upkeep', elapsed: 32, done: 1, until: 40000, work: 3 };
    expect(readShift(s)).toEqual(s);
    for (const raw of [null, {}, { ...s, done: 4 }, { ...s, done: 1.5 }, { ...s, elapsed: Infinity },
      { ...s, work: 20 }, { ...s, until: NaN }, { ...s, elapsed: -1 }, { ...s, elapsed: 86400 }, { ...s, job: 'taxi' }]) expect(readShift(raw)).toBeNull();
  });
  it('úklidová povinnost používá stejný okruh, ale nepřidává mzdu', () => {
    const shift = { job: 'upkeep', done: 2, elapsed: 3600, until: Number.MAX_SAFE_INTEGER, work: null, communityService: true } as const;
    expect(readShift(shift)).toEqual(shift);
    expect(settlement(shift).amount).toBe(0);
    expect(readShift({ ...shift, job: 'leaflets' })).toBeNull();
  });
});

it('nabízí mytí výloh jen o víkendu od osmi do poledne', () => {
  for (const [day, hour, left] of [[5, 8, 0], [6, 7, 0], [6, 8, 4], [0, 11, 1], [6, 12, 0]]) {
    expect(remainingShift('windows', day, hour * 3600)).toBe(left * 3600);
  }
});

it('předání stánku uzavírá ranní směnu a v 19 h už nelze nastoupit', () => {
  for (const [hour, left] of [[9, 0], [10, 4.5], [14, 0.5], [14.5, 4.5], [18, 1], [19, 0]]) {
    expect(remainingShift('stall', 1, hour * 3600)).toBe(left * 3600);
  }
});
