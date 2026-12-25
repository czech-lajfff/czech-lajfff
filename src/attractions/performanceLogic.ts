import { modeRules, type GameMode } from '../core/gameMode';
import { scheduledShows, type ScheduledShow } from '../activities/purchaseRecords';
import { CONCERT_SCHEDULE, modelConcertSchedule, type ConcertSlot, type ConcertVenue } from './calendar';

export type Programme = ScheduledShow['programme'] | 'concert';

export const SHOW_MINUTES: Record<Exclude<Programme, 'concert'>, number> = { theatre: 180, planetarium: 50 };
export const CONCERT_MINUTES = 90;

/** Doložený pořad lze koupit u sálu v herním okně 15 min před začátkem. */
export function scheduledOffer(mode: GameMode, programme: Programme, date: number, seconds: number) {
  if (programme === 'concert') return null;
  if (!modeRules[mode].documentedActivities) return null;
  return scheduledShows.find(s => s.programme === programme && s.date === date && seconds >= s.start - 900 && seconds < s.start) ?? null;
}

export interface ConcertOffer extends ConcertSlot { model: boolean }

/** Prodej jen v poslední čtvrthodině před začátkem; dva doložené dny mají v reálném režimu přednost. */
export function concertOffer(mode: GameMode, venue: ConcertVenue, date: number, seconds: number): ConcertOffer | null {
  const onSale = (s: ConcertSlot) => s.venue === venue && s.date === date && seconds >= s.start - 900 && seconds < s.start;
  const documentedDay = modeRules[mode].documentedActivities ? CONCERT_SCHEDULE.filter(s => s.venue === venue && s.date === date) : [];
  const year = Math.floor(date / 10000), month = Math.floor(date / 100) % 100, dayOfMonth = date % 100;
  // Svátky mívají dvě představení v témže sále, proto se vybírá to, které je právě v prodeji.
  const slots = documentedDay.length ? documentedDay : modelConcertSchedule({ y: year, m: month, d: dayOfMonth });
  const slot = slots.find(onSale);
  return slot ? { ...slot, model: !documentedDay.length } : null;
}

export function sameConcert(a: ConcertOffer | null, b: ConcertOffer | null): boolean {
  return !!a && !!b && a.venue === b.venue && a.date === b.date && a.start === b.start && a.price === b.price &&
    a.model === b.model && a.priceRange?.min === b.priceRange?.min && a.priceRange?.max === b.priceRange?.max;
}

export function showStartLabel(seconds: number): string {
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}`;
}

const CUES: Record<Programme, readonly number[]> = {
  theatre: [0, 45, 65, 110, 130, 177], // dvě dvacetiminutové přestávky, potom děkovačka
  planetarium: [0, 10, 25, 40],
  concert: [0, 40, 55, 87], // 40 min hudby, 15 min přestávka, druhá část a potlesk
};

export function showState(programme: Programme, startedAt: number, now: number) {
  const seconds = Math.max(0, now - startedAt);
  const duration = programme === 'concert' ? CONCERT_MINUTES : SHOW_MINUTES[programme];
  const remaining = Math.max(0, duration * 60 - seconds);
  const cues = CUES[programme];
  let cue = cues.length - 1;
  while (cue > 0 && seconds < cues[cue] * 60) cue--;
  return { waiting: Math.max(0, startedAt - now), seconds, remaining, cue, progress: Math.min(1, seconds / (duration * 60)) };
}
