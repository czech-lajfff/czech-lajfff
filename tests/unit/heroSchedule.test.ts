import { describe, expect, it } from 'vitest';
import { formatHour, sunTimes } from '../../src/city/sun';
import { heroWatchWindow, pragueClockAt } from '../../src/modes/heroSchedule';

function day(year: number, month: number, day: number, hour: number, minute = 0) {
  return { year, month, day, hour, minute };
}

describe('Pérákova noční služba', () => {
  it('v noci před svítáním navazuje na včerejší západ a končí dnešním východem', () => {
    const clock = day(2026, 12, 18, 3);
    const yesterday = sunTimes(2026, 11, 17);
    const today = sunTimes(2026, 11, 18);
    expect(heroWatchWindow(clock)).toEqual({ active: true, start: formatHour(yesterday.set), end: formatHour(today.rise) });
  });

  it('přes den plánuje až následující západ a ranní východ', () => {
    const today = sunTimes(2026, 5, 21);
    const tomorrow = sunTimes(2026, 5, 22);
    const window = heroWatchWindow(day(2026, 6, 21, 12));
    expect(window).toEqual({ active: false, start: formatHour(today.set), end: formatHour(tomorrow.rise) });
  });

  it('na hranici východu končí a na hranici západu začíná nová hlídka', () => {
    const times = sunTimes(2026, 11, 18);
    const riseMinute = Math.round(times.rise * 60), setMinute = Math.round(times.set * 60);
    const at = (total: number) => day(2026, 12, 18, Math.floor(total / 60), total % 60);
    expect(heroWatchWindow(at(riseMinute - 1)).active).toBe(true);
    expect(heroWatchWindow(at(riseMinute)).active).toBe(false);
    expect(heroWatchWindow(at(setMinute - 1)).active).toBe(false);
    expect(heroWatchWindow(at(setMinute)).active).toBe(true);
  });

  it('pražské datum i letní čas bere podle pásma Evropa/Praha, ne počítače', () => {
    expect(pragueClockAt(new Date('2026-03-29T00:30:00Z'))).toEqual(day(2026, 3, 29, 1, 30));
    expect(pragueClockAt(new Date('2026-03-29T01:30:00Z'))).toEqual(day(2026, 3, 29, 3, 30));
  });
});
