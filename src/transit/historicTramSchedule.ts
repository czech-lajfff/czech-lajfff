/** Documented and modelled seasonal service for Prague historic route 41. */

import { publicHoliday } from '../attractions/calendar';

export interface HistoricDay { y: number; m: number; d: number; wd?: number }
export type HistoricLine41Day = 'unpublished' | 'offSeason' | 'noService' | 'service' | 'modelSchedule';
export type HistoricLine41Precision = 'none' | 'approximate' | 'published' | 'modelled';

export interface Historic41Stop {
  name: string;
  /** Minute after departure from Vozovna Střešovice, as printed in the autumn timetable. */
  publishedMinute: number;
  /** Simulation minute; the second stop printed in the same minute needs a half-minute movement gap. */
  runMinute: number;
  /** Stop marked with an “x” in the timetable. */
  onRequest?: boolean;
}

/** Stops, order and approximate times from the PID autumn timetable valid from 31 Aug 2026.
 * Source: https://jrportal.dpp.cz/DataFTP/JRPortalData/_41/20260831/41_(867_7)T.pdf */
export const HISTORIC_41_STOPS: readonly Historic41Stop[] = [
  { name: 'Vozovna Střešovice', publishedMinute: 0, runMinute: 0 },
  { name: 'Brusnice', publishedMinute: 2, runMinute: 2 },
  { name: 'Pražský hrad', publishedMinute: 3, runMinute: 3 },
  { name: 'Královský letohrádek', publishedMinute: 5, runMinute: 5 },
  { name: 'Sparta', publishedMinute: 9, runMinute: 9 },
  { name: 'Letenské náměstí', publishedMinute: 11, runMinute: 11 },
  { name: 'Kamenická', publishedMinute: 12, runMinute: 12 },
  { name: 'Strossmayerovo náměstí', publishedMinute: 13, runMinute: 13 },
  { name: 'Veletržní palác', publishedMinute: 14, runMinute: 14 },
  { name: 'Výstaviště', publishedMinute: 17, runMinute: 17 },
  { name: 'Planetárium Praha', publishedMinute: 19, runMinute: 19 },
  { name: 'Výstaviště', publishedMinute: 20, runMinute: 20 },
  { name: 'Veletržní palác', publishedMinute: 20, runMinute: 20.5 },
  { name: 'Strossmayerovo náměstí', publishedMinute: 22, runMinute: 22 },
  { name: 'Vltavská', publishedMinute: 24, runMinute: 24 },
  { name: 'Štvanice', publishedMinute: 25, runMinute: 25, onRequest: true },
  { name: 'Těšnov', publishedMinute: 26, runMinute: 26, onRequest: true },
  { name: 'Bílá labuť', publishedMinute: 28, runMinute: 28 },
  { name: 'Náměstí Republiky', publishedMinute: 30, runMinute: 30 },
  { name: 'Dlouhá třída', publishedMinute: 31, runMinute: 31 },
  { name: 'Čechův most', publishedMinute: 34, runMinute: 34 },
  { name: 'Právnická fakulta', publishedMinute: 35, runMinute: 35 },
  { name: 'Malostranská', publishedMinute: 39, runMinute: 39 },
  { name: 'Královský letohrádek', publishedMinute: 43, runMinute: 43 },
  { name: 'Pražský hrad', publishedMinute: 44, runMinute: 44 },
  { name: 'Brusnice', publishedMinute: 45, runMinute: 45 },
  { name: 'Vozovna Střešovice', publishedMinute: 47, runMinute: 47 },
];

/** Adult single fare from https://muzeum.dpp.cz/cz/historicky-provoz/historicka-linka-41 . */
export const HISTORIC_41_FARE = 150;
export const HISTORIC_41_RUN_SECONDS = 47 * 60;
export const HISTORIC_41_STOP_DWELL_SECONDS = 5;

const SEASON_2026_FROM = 20260328;
const SEASON_2026_TO = 20261117;
const AUTUMN_TIMETABLE_FROM = 20260831;
const PUBLISHED_DEPARTURES = [630, 720, 810, 900, 990] as const;
// Before the autumn timetable was published, only approximate 10:00–18:00 hours and a 90-minute interval were documented.
const APPROXIMATE_DEPARTURES = [600, 690, 780, 870, 960] as const;

const ymd = (day: HistoricDay): number => day.y * 10000 + day.m * 100 + day.d;
const weekday = (day: HistoricDay): number => day.wd ?? new Date(day.y, day.m - 1, day.d).getDay();
const weekend = (day: HistoricDay): boolean => weekday(day) === 0 || weekday(day) === 6;

/** Model seasons begin on the last Saturday in March, following the documented late-March starts. */
export function line41ModelSeasonStart(year: number): HistoricDay {
  const lastDay = new Date(year, 3, 0).getDate();
  let date = lastDay;
  while (new Date(year, 2, date).getDay() !== 6) date--;
  return { y: year, m: 3, d: date };
}

function modelSeasonContains(day: HistoricDay): boolean {
  return day.y >= 2027 && ymd(day) >= ymd(line41ModelSeasonStart(day.y)) && ymd(day) <= day.y * 10000 + 1117;
}

function modeledServiceDay(day: HistoricDay): boolean {
  // publicHoliday includes movable Good Friday and Easter Monday via calendar.ts/easterSunday.
  return weekend(day) || publicHoliday(day);
}

/** True from 18 November until the next seasonal start, for every winter after the published 2026 season. */
export function line41WinterBreak(day: HistoricDay): boolean {
  if (day.y < 2026) return false;
  const date = ymd(day);
  const seasonStart = day.y === 2026 ? SEASON_2026_FROM : ymd(line41ModelSeasonStart(day.y));
  const currentWinterStart = day.y * 10000 + 1118;
  const nextSeasonStart = ymd(line41ModelSeasonStart(day.y + 1));
  const previousWinterStart = (day.y - 1) * 10000 + 1118;
  return (date >= previousWinterStart && date < seasonStart) || (date >= currentWinterStart && date < nextSeasonStart);
}

/**
 * Seasons before 2026 are outside this model. The exact 2026 season remains the DPP-published one;
 * later seasons use an explicitly modelled late-March–17-November window, on weekends and holidays.
 */
export function line41Day(day: HistoricDay): HistoricLine41Day {
  if (day.y < 2026) return 'unpublished';
  const date = ymd(day);
  if (day.y === 2026) {
    if (date < SEASON_2026_FROM || date > SEASON_2026_TO) return 'offSeason';
    return modeledServiceDay(day) ? 'service' : 'noService';
  }
  if (!modelSeasonContains(day)) return 'offSeason';
  return modeledServiceDay(day) ? 'modelSchedule' : 'noService';
}

/**
 * Gameplay modes without documented-activity rules may offer the weekend ride out of season.
 * It still uses a clearly labelled model timetable, never an assertion about actual DPP service.
 */
export function line41DayForMode(day: HistoricDay, documentedActivities: boolean): HistoricLine41Day {
  const state = line41Day(day);
  if (documentedActivities || state === 'service' || state === 'modelSchedule' || !modeledServiceDay(day)) return state;
  return 'modelSchedule';
}

export function line41DeparturePrecision(day: HistoricDay, documentedActivities = true): HistoricLine41Precision {
  const state = line41DayForMode(day, documentedActivities);
  if (state === 'modelSchedule') return 'modelled';
  if (state !== 'service') return 'none';
  return ymd(day) >= AUTUMN_TIMETABLE_FROM ? 'published' : 'approximate';
}

/** Minutes after midnight; before 31 Aug this is explicitly a model based on the published interval, not exact times. */
export function line41Departures(day: HistoricDay, documentedActivities = true): readonly number[] {
  const state = line41DayForMode(day, documentedActivities);
  if (state !== 'service' && state !== 'modelSchedule') return [];
  if (state === 'modelSchedule') return PUBLISHED_DEPARTURES;
  return ymd(day) >= AUTUMN_TIMETABLE_FROM ? PUBLISHED_DEPARTURES : APPROXIMATE_DEPARTURES;
}

export function nextLine41Departure(day: HistoricDay, hour: number, documentedActivities = true): number | undefined {
  return line41Departures(day, documentedActivities).find(minute => minute >= hour * 60);
}

/** Timetable arrival times at a stop in seconds after midnight, if exact or modelled times are available. */
export function line41DeparturesAtStop(
  day: HistoricDay, nowSeconds: number, stopIndex: number, limit = 3, documentedActivities = true,
): number[] {
  const precision = line41DeparturePrecision(day, documentedActivities);
  if (precision !== 'published' && precision !== 'modelled') return [];
  const stop = HISTORIC_41_STOPS[stopIndex];
  if (!stop) return [];
  return line41Departures(day, documentedActivities)
    .map(minute => minute * 60 + stop.publishedMinute * 60)
    .filter(seconds => seconds >= nowSeconds)
    .slice(0, limit);
}

export interface Historic41Trip { departure: number; elapsed: number }

/** The vehicle exists only during a scheduled circuit, not throughout the full operating window. */
export function line41TripAt(day: HistoricDay, seconds: number, documentedActivities = true): Historic41Trip | null {
  for (const minute of line41Departures(day, documentedActivities)) {
    const departure = minute * 60;
    const elapsed = seconds - departure;
    if (elapsed >= 0 && elapsed < HISTORIC_41_RUN_SECONDS) return { departure, elapsed };
  }
  return null;
}

export interface Historic41Position {
  s: number;
  speed: number;
  stoppedAt: number;
  next: number;
  dwell: number;
}

/** Position and dwell state derived from the timetable's stop times. */
export function line41Position(stopS: readonly number[], elapsed: number): Historic41Position | null {
  if (stopS.length !== HISTORIC_41_STOPS.length || elapsed < 0 || elapsed >= HISTORIC_41_RUN_SECONDS) return null;
  const at = HISTORIC_41_STOPS.map(stop => stop.runMinute * 60);
  for (let i = 0; i < stopS.length - 1; i++) {
    const arrival = at[i];
    const depart = arrival + HISTORIC_41_STOP_DWELL_SECONDS;
    const nextArrival = at[i + 1];
    if (elapsed >= arrival && elapsed < arrival + HISTORIC_41_STOP_DWELL_SECONDS) {
      return { s: stopS[i], speed: 0, stoppedAt: i, next: i + 1, dwell: arrival + HISTORIC_41_STOP_DWELL_SECONDS - elapsed };
    }
    if (elapsed < nextArrival) {
      const duration = nextArrival - depart;
      const f = Math.max(0, Math.min(1, (elapsed - depart) / duration));
      return {
        s: stopS[i] + (stopS[i + 1] - stopS[i]) * f,
        speed: (stopS[i + 1] - stopS[i]) / duration,
        stoppedAt: -1,
        next: i + 1,
        dwell: 0,
      };
    }
  }
  return null;
}
