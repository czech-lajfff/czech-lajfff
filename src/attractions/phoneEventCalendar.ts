import { addDays, inRange, marathonDate, matejskaHours, matejskaRange, newYearPhase, signalRange, ymd, type Day } from './calendar';
import { RINK_SEASON, rinkSessions, type RinkId } from './rinkSchedule';

type EventId = 'newYear' | 'matejska' | 'marathon' | 'signal' | RinkId;
interface EventDates { from: Day; to: Day; estimated: boolean }
interface PhoneEvent extends EventDates { id: EventId }

const oneDay = (day: Day, estimated = false): EventDates => ({ from: day, to: day, estimated });
const newYear = (year: number): EventDates => oneDay({ y: year, m: 12, d: 31 });
const marathon = (year: number): EventDates => {
  const { day, estimated } = marathonDate(year);
  return oneDay(day, estimated);
};

const annual = [
  { id: 'newYear', dates: newYear },
  { id: 'matejska', dates: matejskaRange },
  { id: 'marathon', dates: marathon },
  { id: 'signal', dates: signalRange },
] as const;

/** Jeden termín na akci, včetně svátečního programu, který pokračuje přes půlnoc. */
export function phoneEventCalendar(day: Day, hour: number): { today: PhoneEvent[]; forthcoming: PhoneEvent[] } {
  const today: PhoneEvent[] = [], forthcoming: PhoneEvent[] = [];
  for (const { id, dates } of annual) {
    let event = dates(day.y);
    if (id === 'newYear' && day.m === 1 && newYearPhase(day, hour) !== 'none') {
      today.push({ id, ...dates(day.y - 1) });
      continue;
    }
    if (inRange(day, event.from, event.to)) {
      if (id !== 'matejska' || matejskaHours(day)) {
        today.push({ id, ...event });
        continue;
      }
      event = { ...event, from: addDays(day, 1) };
    }
    if (ymd(day) > ymd(event.to) || ymd(event.from) > ymd(event.to)) event = dates(day.y + 1);
    forthcoming.push({ id, ...event });
  }

  for (const id of Object.keys(RINK_SEASON) as RinkId[]) {
    const { from, to } = RINK_SEASON[id];
    if (rinkSessions(id, day).length) today.push({ id, from, to, estimated: false });
    else if (ymd(day) < ymd(from)) forthcoming.push({ id, from, to, estimated: false });
  }
  forthcoming.sort((a, b) => ymd(a.from) - ymd(b.from));
  return { today, forthcoming };
}
