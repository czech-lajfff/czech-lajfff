import { formatHour, sunTimes } from '../city/sun';

/** Místní občanský čas na pražských hodinách; měsíc je číslován 1–12. */
export interface PragueClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export interface HeroWatchWindow {
  /** Nový případ lze nabídnout pouze od západu do východu Slunce. */
  active: boolean;
  start: string;
  end: string;
}

/** Převod jednoho okamžiku na pražské datum a čas bez závislosti na pásmu počítače. */
export function pragueClockAt(instant: Date): PragueClock {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(p => p.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day'), hour: part('hour'), minute: part('minute') };
}

function calendarDay(clock: PragueClock, offset: number): PragueClock {
  const date = new Date(Date.UTC(clock.year, clock.month - 1, clock.day + offset));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: 0, minute: 0 };
}

/**
 * Okno noční hlídky podle vypočteného východu a západu Slunce v Praze. Zaokrouhlení na minutu odpovídá
 * zobrazenému časovému oknu; používá se stejný astronomický model jako ve zbytku hry.
 */
export function heroWatchWindow(clock: PragueClock): HeroWatchWindow {
  const today = sunTimes(clock.year, clock.month - 1, clock.day);
  const yesterdayDate = calendarDay(clock, -1), tomorrowDate = calendarDay(clock, 1);
  const yesterday = sunTimes(yesterdayDate.year, yesterdayDate.month - 1, yesterdayDate.day);
  const tomorrow = sunTimes(tomorrowDate.year, tomorrowDate.month - 1, tomorrowDate.day);
  const nowMinute = clock.hour * 60 + clock.minute;
  const riseMinute = Math.round(today.rise * 60);
  const setMinute = Math.round(today.set * 60);

  if (nowMinute < riseMinute) {
    return { active: true, start: formatHour(yesterday.set), end: formatHour(today.rise) };
  }
  if (nowMinute >= setMinute) {
    return { active: true, start: formatHour(today.set), end: formatHour(tomorrow.rise) };
  }
  return { active: false, start: formatHour(today.set), end: formatHour(tomorrow.rise) };
}

/** Časové okno pro právě probíhající okamžik; samostatná funkce usnadňuje testování. */
export function currentHeroWatch(now = new Date()): HeroWatchWindow {
  return heroWatchWindow(pragueClockAt(now));
}
