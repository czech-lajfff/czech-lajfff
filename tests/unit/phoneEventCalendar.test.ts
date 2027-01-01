import { describe, expect, it } from 'vitest';
import { phoneEventCalendar } from '../../src/attractions/phoneEventCalendar';

const d = (y: number, m: number, day: number) => ({ y, m, d: day });
const ids = (events: ReturnType<typeof phoneEventCalendar>['today']) => events.map(({ id }) => id);

describe('Events & places calendar', () => {
  it('keeps the New Year and scheduled rinks in Today at 23:50, with next year in date order', () => {
    const { today, forthcoming } = phoneEventCalendar(d(2026, 12, 31), 23 + 50 / 60);
    expect(ids(today)).toEqual(['newYear', 'wenceslas', 'letna']);
    expect(forthcoming).toEqual([
      { id: 'matejska', from: d(2027, 2, 20), to: d(2027, 4, 18), estimated: true },
      { id: 'marathon', from: d(2027, 5, 2), to: d(2027, 5, 2), estimated: false },
      { id: 'signal', from: d(2027, 10, 14), to: d(2027, 10, 17), estimated: false },
    ]);
  });

  it('keeps the same New Year celebration in Today at 00:05, then shows the next edition', () => {
    const newYearsDay = d(2027, 1, 1);
    const { today, forthcoming } = phoneEventCalendar(newYearsDay, 5 / 60);
    expect(ids(today)).toEqual(['newYear', 'wenceslas', 'letna']);
    expect(today[0].from).toEqual(d(2026, 12, 31));
    expect(ids(forthcoming)).toEqual(['matejska', 'marathon', 'signal']);

    const after = phoneEventCalendar(newYearsDay, 2);
    expect(ids(after.today)).toEqual(['wenceslas', 'letna']);
    expect(after.forthcoming.at(-1)).toMatchObject({ id: 'newYear', from: d(2027, 12, 31) });
  });

  it('has no scheduled events on an ordinary June day and rolls past annual events forward', () => {
    const { today, forthcoming } = phoneEventCalendar(d(2027, 6, 15), 12);
    expect(today).toEqual([]);
    expect(ids(forthcoming)).toEqual(['signal', 'newYear', 'matejska', 'marathon']);
    expect(forthcoming[3]).toMatchObject({ from: d(2028, 5, 7), estimated: true });
  });

  it('puts the marathon in Today on race day and advances to the following edition the next day', () => {
    const raceDay = phoneEventCalendar(d(2026, 5, 3), 8);
    expect(ids(raceDay.today)).toEqual(['marathon']);
    expect(ids(raceDay.forthcoming)).not.toContain('marathon');
    const after = phoneEventCalendar(d(2026, 5, 4), 12);
    expect(after.forthcoming.find(({ id }) => id === 'marathon')).toMatchObject({ from: d(2027, 5, 2), estimated: false });
  });

  it.each([d(2026, 2, 21), d(2026, 4, 19)])('shows the fair on both boundary dates (%o)', (day) => {
    const { today, forthcoming } = phoneEventCalendar(day, 9);
    expect(ids(today)).toEqual(['matejska']);
    expect(ids(forthcoming)).not.toContain('matejska');
  });

  it('lists the fair’s next opening when it is closed on Monday and rolls it forward after the last day', () => {
    const closedMonday = phoneEventCalendar(d(2026, 2, 23), 12);
    expect(ids(closedMonday.today)).not.toContain('matejska');
    expect(closedMonday.forthcoming[0]).toMatchObject({ id: 'matejska', from: d(2026, 2, 24) });
    const after = phoneEventCalendar(d(2026, 4, 20), 12);
    expect(after.forthcoming.find(({ id }) => id === 'matejska')).toMatchObject({ from: d(2027, 2, 20), estimated: true });
  });

  it('lists confirmed rink openings in date order before the seasons start', () => {
    const { today, forthcoming } = phoneEventCalendar(d(2026, 11, 12), 12);
    expect(today).toEqual([]);
    expect(forthcoming.slice(0, 2)).toMatchObject([
      { id: 'letna', from: d(2026, 11, 14), estimated: false },
      { id: 'wenceslas', from: d(2026, 11, 28), estimated: false },
    ]);
  });
});
