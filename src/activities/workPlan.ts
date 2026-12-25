// Stálý úvazek (#201): rozvrh směn, který si přečte i samostatný život postavy (#257). Čistá logika bez světa a UI.
import { pragueClock, pragueOffset } from '../core/GameTime';
import type { Effort } from '../player/energy';
import type { RatingKind } from '../missions/rating';
import { busPay } from '../transit/driverJobLogic';
import { inspectorPay } from '../transit/inspectorLogic';

const DAY = 86_400_000, HOUR = 3_600_000;

/** Námaha při práci; kurýr a sběrač odpadu se unaví podle skutečného pohybu, tady je hodnota pro práci mimo obraz. */
export type WorkEffort = Extract<Effort, 'awake' | 'walk' | 'run'>;
export const workEffort = (kind: RatingKind): WorkEffort =>
  kind === 'inspector' || kind === 'courier' || kind === 'waste' ? 'walk' : 'awake';

/** Mzda v Kč za odpracované sekundy, stejná jako při ruční práci. Taxi a kurýr jsou placení od zakázky, úvazek nemají. */
const HOURLY_PAY = { inspector: inspectorPay, bus: (s: number) => busPay(s, s), trolleybus: (s: number) => busPay(s, s) } as const;
export type EmployedKind = keyof typeof HOURLY_PAY;
export const EMPLOYED_KINDS = Object.keys(HOURLY_PAY) as EmployedKind[];

export interface Employment {
  kind: EmployedKind;
  /** nástup do práce, UTC v ms */ since: number;
  /** kde směna začíná (souřadnice mapy) */ place: { x: number; z: number };
}

export interface PlannedShift {
  /** stejné při každém výpočtu: profese a pražský den */ id: string;
  kind: EmployedKind;
  /** UTC v ms */ fromMs: number; toMs: number;
  place: { x: number; z: number };
  effort: WorkEffort;
  payCents: number;
}

/**
 * Ranní směna od pondělí do pátku: 8 placených hodin a půlhodinová neplacená přestávka na jídlo
 * (zákoník práce § 79 a § 88). Začátek v 6 hodin je zjednodušení, skutečné turnusy se střídají.
 */
export const SHIFT_START = 6, PAID_HOURS = 8, BREAK_HOURS = 0.5;

/** Právě běžící a nejbližší další směny, nejvýš `count`. Bez úvazku prázdné. */
export function nextShifts(job: Employment | null | undefined, nowMs: number, count = 5): PlannedShift[] {
  const out: PlannedShift[] = [];
  if (!job || !Number.isFinite(nowMs)) return out;
  const from = Math.max(nowMs, job.since);
  // den 0 = čtvrtek 1. 1. 1970
  for (let day = pragueClock(from).day; out.length < count; day++) {
    const weekday = (day + 4) % 7;
    if (weekday === 0 || weekday === 6) continue;
    const local = day * DAY + SHIFT_START * HOUR, fromMs = local - pragueOffset(local - HOUR);
    const toMs = fromMs + (PAID_HOURS + BREAK_HOURS) * HOUR;
    // dnešní rozběhnutá směna platí dál, ale kdo nastoupil až během ní, začíná příštím dnem
    if (toMs <= nowMs || fromMs < job.since) continue;
    out.push({ id: `${job.kind}:${day}`, kind: job.kind, fromMs, toMs, place: { ...job.place },
      effort: workEffort(job.kind), payCents: HOURLY_PAY[job.kind](PAID_HOURS * 3600) * 100 });
  }
  return out;
}

/** Úvazek z uložené pozice; poškozený záznam se zahodí. */
export function readEmployment(raw: unknown): Employment | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>, p = (r.place ?? {}) as Record<string, unknown>;
  if (typeof r.kind !== 'string' || !Object.hasOwn(HOURLY_PAY, r.kind)) return null;
  const { since } = r, { x, z } = p;
  if (![since, x, z].every((v) => typeof v === 'number' && Number.isFinite(v)) || (since as number) < 0) return null;
  return { kind: r.kind as EmployedKind, since: since as number, place: { x: x as number, z: z as number } };
}
