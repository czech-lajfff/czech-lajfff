import { resumeUntil } from '../../core/GameTime';

// Jedna zakázka je krátký okruh z delší směny, nikoli odměna za celé odpoledne.

const MARKET_COUNTER = [-22.2, 303.7] as const;
export const JOBS = {
  stall: { rate: 150, hours: 4.5, seconds: 30, route: [
    MARKET_COUNTER, MARKET_COUNTER, MARKET_COUNTER, MARKET_COUNTER,
  ] },
  windows: { rate: 140, hours: 4, seconds: 180, route: [
    [62.1, 19.2], [130.1, 16.2], [157.9, 23.7], [193.5, 45.8],
  ] },
  leaflets: { rate: 200, hours: 3, seconds: 8, route: [
    [0.4, 57.7], [25.7, 83.3], [103.8, 167.1], [118.3, 185],
  ] },
  upkeep: { rate: 160, hours: 4, seconds: 20, route: [
    [-984.2, 148.6], [-998.6, 254.5], [-927.8, 315.7], [-967.4, 427.5],
  ] },
} as const;
/** po takové době bez úkonu se další čas neplatí (s), stejně jako u revizora */
export const IDLE_LIMIT = 600;
export type Job = keyof typeof JOBS;
export function isJob(value: unknown): value is Job {
  return typeof value === 'string' && Object.hasOwn(JOBS, value);
}
export interface Shift { job: Job; done: number; elapsed: number; until: number; work: number | null; communityService?: true }
export const duration = (job: Job) => JOBS[job].hours * 3600;
// Vstoupit lze i do rozehrané směny, pozdní příchod ale neposune její konec.
export function remainingShift(job: Job, weekday: number, seconds: number): number {
  if (job === 'stall') {
    if (seconds < 10 * 3600 || seconds >= 19 * 3600) return 0;
    const changeover = 10 * 3600 + duration(job);
    return (seconds < changeover ? changeover : 19 * 3600) - seconds;
  }
  if (job === 'windows') {
    if ((weekday !== 0 && weekday !== 6) || seconds < 8 * 3600) return 0;
    return Math.max(0, 12 * 3600 - seconds);
  }
  return duration(job);
}
export function readShift(raw: unknown): Shift | null {
  if (!raw || typeof raw !== 'object') return null;
  const { job, done, elapsed, until, work, communityService } = raw as Partial<Shift>;
  if (!isJob(job) || typeof done !== 'number' || !Number.isInteger(done) ||
    done < 0 || done >= JOBS[job].route.length || typeof elapsed !== 'number' || !Number.isFinite(elapsed) ||
    elapsed < 0 || elapsed > duration(job) || typeof until !== 'number' || !Number.isFinite(until) ||
    !(work === null || (typeof work === 'number' && Number.isFinite(work) && work >= 0 && work < JOBS[job].seconds)) ||
    (communityService !== undefined && communityService !== true) || (communityService === true && job !== 'upkeep')) return null;
  return { job, done, elapsed, until, work, ...(communityService === true ? { communityService: true as const } : {}) };
}
/** Starší save měl konec směny v čase od začátku hry; jízdenkám se zbývající doba už převádí stejně. */
export function resumeWalkingShift(raw: unknown, saved: { day: number; seconds: number }, now: number): Shift | null {
  const shift = readShift(raw);
  return shift && { ...shift, until: resumeUntil(shift.until, saved, now) };
}
export function settlement(s: Pick<Shift, 'job' | 'elapsed' | 'done' | 'communityService'>) {
  const count = JOBS[s.job].route.length;
  return { amount: s.communityService ? 0 : s.done ? Math.round(JOBS[s.job].rate * Math.min(duration(s.job), s.elapsed) / 3600) : 0,
    coverage: Math.round(100 * s.done / count) };
}
