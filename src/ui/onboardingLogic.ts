// Čistá logika prvního spuštění a onboardingu (#1225): průběh průvodce, přeskočení a znovuotevření
// nápovědy a noční upozornění na zavřené místo. Bez DOM, textů a herních systémů.
import { isOpenAt, zooHours, type Day } from '../attractions/calendar';
import { museumHours } from '../activities/purchaseLogic';
import type { TransitData } from '../data/types';
import { isNightPeriod, metroOpen } from '../transit/schedule';
import type { TripState, TripStepId } from '../activities/tripLogic';

/** Orloj je na začátku přímo v záběru, proto jde fotka hned za ovládáním. */
export const ONBOARDING_STEPS = ['controls', 'photo', 'phone', 'trip', 'ticket', 'bridge', 'tram', 'save'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Krok průvodce splněný krokem Výletu po Praze (odměny a navigaci řeší Trip). */
export const ONBOARDING_TRIP_STEPS: Readonly<Partial<Record<OnboardingStep, TripStepId>>> = {
  ticket: 'ticket',
  photo: 'orloj',
  bridge: 'bridge',
  tram: 'tram',
};

export interface OnboardingState {
  readonly v: 1;
  /** Hráč nápovědu přeskočil; `reopenOnboarding` ho vrátí k prvnímu nesplněnému kroku. */
  readonly skipped: boolean;
  /** Splněné kroky v pořadí ONBOARDING_STEPS, bez duplicit. */
  readonly done: OnboardingStep[];
}

export interface OnboardingFacts {
  /** Hráč už se pohnul (alespoň jeden krok postavy). */
  readonly moved: boolean;
  /** Hráč už otevřel telefon. */
  readonly phoneOpened: boolean;
  /** Hráč už otevřel aplikaci Výlet po Praze. */
  readonly tripOpened: boolean;
  readonly trip: TripState;
  /** Hráč už úspěšně uložil hru. */
  readonly saved: boolean;
}

/** Nový hráč bez uložené hry začíná průvodcem; pokračující hráč ho má splněný. */
export function initialOnboarding(hasSave: boolean): OnboardingState {
  return { v: 1, skipped: false, done: hasSave ? [...ONBOARDING_STEPS] : [] };
}

/** Načtení stavu z uloženého objektu: neznámé, duplicitní nebo poškozené položky se zahodí. */
export function sanitizeOnboarding(raw: unknown): OnboardingState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (raw as { v?: unknown }).v !== 1)
    return initialOnboarding(false);
  const source = raw as { skipped?: unknown; done?: unknown };
  const skipped = source.skipped === true;
  const present = new Set<string>(
    Array.isArray(source.done) ? source.done.filter((step): step is string => typeof step === 'string') : [],
  );
  // Dřívější průvodce končil po mostě. Hotovou nápovědu už znovu neotvíráme.
  if (ONBOARDING_STEPS.every(step => step === 'tram' || present.has(step))) present.add('tram');
  return { v: 1, skipped, done: ONBOARDING_STEPS.filter(step => present.has(step)) };
}

/** První nesplněný krok, nebo null při přeskočení či dokončení průvodce. */
export function currentOnboardingStep(state: OnboardingState): OnboardingStep | null {
  if (state.skipped) return null;
  return ONBOARDING_STEPS.find(step => !state.done.includes(step)) ?? null;
}

/** Posune průvodce podle toho, co hráč už stihl (i mimo pořadí kroků). */
export function advanceOnboarding(state: OnboardingState, facts: OnboardingFacts): OnboardingState {
  if (state.skipped) return state;
  const done = new Set<OnboardingStep>(state.done);
  if (facts.moved || facts.phoneOpened) done.add('controls');
  if (facts.phoneOpened) done.add('phone');
  // fotka orloje přichází v průvodci dřív než telefon, sama tedy neznamená, že hráč Výlet zná
  if (facts.tripOpened || facts.trip.done.some(step => step !== 'orloj')) done.add('trip');
  for (const [step, tripStep] of Object.entries(ONBOARDING_TRIP_STEPS) as [OnboardingStep, TripStepId][]) {
    if (facts.trip.done.includes(tripStep)) done.add(step);
  }
  // Výlet uchová i dřívější uložení. Bez jízdy by se takový stav při načtení
  // nedal odlišit od dokončeného průvodce ve starých pozicích.
  if (!done.has('tram')) done.delete('save');
  else if (facts.saved || facts.trip.done.includes('save')) done.add('save');
  const next = ONBOARDING_STEPS.filter(step => done.has(step));
  if (next.length === state.done.length && next.every((step, i) => step === state.done[i])) return state;
  return { ...state, done: next };
}

/** Samostatné potvrzení kroku (např. po zavření úvodní karty ovládání). */
export function completeOnboardingStep(state: OnboardingState, step: OnboardingStep): OnboardingState {
  if (state.skipped || state.done.includes(step)) return state;
  const done = new Set<OnboardingStep>([...state.done, step]);
  return { ...state, done: ONBOARDING_STEPS.filter(item => done.has(item)) };
}

export function skipOnboarding(state: OnboardingState): OnboardingState {
  return state.skipped ? state : { ...state, skipped: true };
}

/** Znovu otevře nápovědu; po dokončení celého průvodce začne znovu od ovládání. */
export function reopenOnboarding(state: OnboardingState): OnboardingState {
  const complete = ONBOARDING_STEPS.every(step => state.done.includes(step));
  if (!state.skipped && !complete) return state;
  return { ...state, skipped: false, done: complete ? [] : state.done };
}

export type NightClosedPlace = 'metro' | 'zoo' | 'museums';

export interface NightStartHelp {
  /** Noční provoz PID (0:00–4:30), kdy jezdí jen noční spoje; otevření metra řídí jízdní řád. */
  readonly night: boolean;
  readonly closed: NightClosedPlace[];
  readonly allClosed: boolean;
}

/**
 * Co je při startu ve skutečném pražském čase zavřené. Metro řídí stejný výpočet jako herní metro
 * (`metroOpen` podle jízdního řádu, bez dat záložní 4:45–24:00), Zoo skutečnou sezónní otevírací
 * dobou (`zooHours`) a muzea herní otevírací dobou muzeí (`museumHours`).
 */
export function nightStartHelp(day: Day, seconds: number, routes?: TransitData['routes']): NightStartHelp {
  const safeSeconds = Number.isFinite(seconds) ? ((seconds % 86400) + 86400) % 86400 : 0;
  const hour = safeSeconds / 3600;
  const wd = day.wd ?? new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();
  const calendarDay = { y: day.y, m: day.m, d: day.d, wd };
  const night = isNightPeriod(safeSeconds);
  // Stejná záložní doba jako hra: prázdná data nechají metroOpen spočítat METRO_FALLBACK (4:45–24:00).
  const date = new Date(day.y, day.m - 1, day.d, 12);
  const metroClosed = !metroOpen({ routes: routes ?? [] }, safeSeconds, date).open;
  const zooClosed = !isOpenAt(zooHours(calendarDay), hour);
  const museumsClosed = !isOpenAt(museumHours(calendarDay), hour);
  const closed: NightClosedPlace[] = [];
  if (metroClosed) closed.push('metro');
  if (zooClosed) closed.push('zoo');
  if (museumsClosed) closed.push('museums');
  return { night, closed, allClosed: closed.length === 3 };
}

/** Co má karta průvodce právě teď vypsat jako zavřené: v noci vše zavřené, jinak jen když nejede ani metro. */
export function closedNow(day: Day, seconds: number, routes?: TransitData['routes']): NightClosedPlace[] {
  const help = nightStartHelp(day, seconds, routes);
  return help.night || help.allClosed ? help.closed : [];
}

/** Daleko od orloje je užitečnější cesta zpět než popis spouště fotoaparátu. */
export function needsClockDirections(step: OnboardingStep | null, pos: { x: number; z: number }, clock: readonly [number, number]): boolean {
  return step === 'photo' && Math.hypot(pos.x - clock[0], pos.z - clock[1]) > 100;
}
