import { JOBS, remainingShift, type Job } from './jobs/shift';

export const WALKING_JOBS = ['stall', 'windows', 'leaflets', 'upkeep'] as const satisfies readonly Job[];
/** Professions with a real, finished work event in the current game (rescue missions are not paid shifts). */
export const CAREERS = ['taxi', 'courier', 'tram', 'bus', 'trolleybus', 'ferry', 'maintenance', 'waste', 'inspector'] as const;
export type Career = typeof CAREERS[number];
export const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
export type Season = typeof SEASONS[number];
export type ChallengeKind = 'photo' | 'shift' | 'visit';

export interface DailyChallenge {
  id: string;
  kind: ChallengeKind;
  target: string;
  done: boolean;
}

export interface DailyBoard {
  date: string;
  seed: number;
  challenges: DailyChallenge[];
}

export interface MilestoneSave {
  version: 1;
  shifts: string[];
  careers: Career[];
  sports: string[];
  seasonMeters: Record<Season, number>;
  nightMeters: number;
  seasons: Season[];
  night: boolean;
  daily: DailyBoard | null;
}

export interface DailyInput {
  date: string;
  weekday: number;
  seconds: number;
  month: number;
  weather: string;
  photos: readonly string[];
  /** Public outdoor photopass subjects with no entry fee or time gate. */
  photoTargets: readonly string[];
  /** Targets that stay practical in rain, snow or low visibility. */
  weatherSafePhotos: readonly string[];
  /** Walkable public outdoor places without a ticket, gate or opening-hours dependency. */
  visitTargets: readonly string[];
  /** Public places retained in winter; seasonal venues are excluded. */
  winterSafeVisits: readonly string[];
}

const EMPTY_METERS = (): Record<Season, number> => ({ winter: 0, spring: 0, summer: 0, autumn: 0 });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(v);
const isDate = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [year, month, day] = v.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
};
const isJob = (v: unknown): v is Job => typeof v === 'string' && Object.hasOwn(JOBS, v);
const isCareer = (v: unknown): v is Career => (CAREERS as readonly string[]).includes(String(v));
const isSeason = (v: unknown): v is Season => (SEASONS as readonly string[]).includes(String(v));

export function emptyMilestones(): MilestoneSave {
  return { version: 1, shifts: [], careers: [], sports: [], seasonMeters: EMPTY_METERS(), nightMeters: 0,
    seasons: [], night: false, daily: null };
}

function sanitizeBoard(raw: unknown): DailyBoard | null {
  if (!isObject(raw) || !isDate(raw.date) || !Number.isSafeInteger(raw.seed) || raw.seed !== dailySeed(raw.date) || !Array.isArray(raw.challenges) || raw.challenges.length !== 3) return null;
  const challenges: DailyChallenge[] = [];
  for (const item of raw.challenges) {
    if (!isObject(item) || !['photo', 'shift', 'visit'].includes(String(item.kind)) || !isId(item.target) || typeof item.done !== 'boolean') return null;
    if (item.kind === 'shift' && !isJob(item.target)) return null;
    challenges.push({ id: `${item.kind}:${item.target}`, kind: item.kind as ChallengeKind, target: item.target, done: item.done });
  }
  if (new Set(challenges.map(c => c.id)).size !== 3) return null;
  return { date: raw.date, seed: raw.seed as number, challenges };
}

/** Aditivní migrace: starší save bez pole získá prázdný přehled, existující záznamy se doplní zvlášť. */
export function readMilestones(raw?: unknown): MilestoneSave {
  if (!isObject(raw)) return emptyMilestones();
  const meters = isObject(raw.seasonMeters) ? raw.seasonMeters : {};
  const safeMeters = (key: Season) => typeof meters[key] === 'number' && Number.isFinite(meters[key])
    ? Math.max(0, Math.min(1_000_000, meters[key] as number)) : 0;
  const unique = (values: unknown, accept: (v: unknown) => v is string): string[] =>
    Array.isArray(values) ? [...new Set(values.filter(accept))] : [];
  const seasons = Array.isArray(raw.seasons) ? [...new Set(raw.seasons.filter(isSeason))] : [];
  return {
    version: 1,
    shifts: unique(raw.shifts, isJob),
    careers: Array.isArray(raw.careers) ? [...new Set(raw.careers.filter(isCareer))] : [],
    sports: unique(raw.sports, isId),
    seasonMeters: { winter: safeMeters('winter'), spring: safeMeters('spring'), summer: safeMeters('summer'), autumn: safeMeters('autumn') },
    nightMeters: typeof raw.nightMeters === 'number' && Number.isFinite(raw.nightMeters) ? Math.max(0, Math.min(1_000_000, raw.nightMeters)) : 0,
    seasons,
    night: raw.night === true,
    daily: sanitizeBoard(raw.daily),
  };
}

/** FNV-1a seed over the Prague calendar date; independent of process, locale and browser. */
export function dailySeed(date: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < date.length; i++) hash = Math.imul(hash ^ date.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

function random(seed: number) {
  let n = seed >>> 0;
  return () => {
    n += 0x6d2b79f5;
    let t = n;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(values: readonly T[], rng: () => number): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Three free, repeatable goals. Visits are public open-air places; work goals are startable all-day shifts.
 * No cash or item reward is attached, so restarting a shift cannot be farmed.
 */
export function createDailyBoard(input: DailyInput): DailyBoard {
  const seed = dailySeed(input.date), rng = random(seed);
  const taken = new Set(input.photos);
  const badVisibility = ['fog', 'rain', 'snow'].includes(input.weather);
  const winter = input.month === 12 || input.month <= 2;
  // In poor visibility avoid viewpoints and open seasonal sites; winter boards use year-round public locations.
  const photoPool = badVisibility ? input.weatherSafePhotos : input.photoTargets;
  const photos = photoPool.filter(id => !taken.has(id));
  const visits = winter ? input.winterSafeVisits : input.visitTargets;
  // These two jobs are genuinely startable all day; timed stall/window shifts could close before midnight.
  const jobs = (['leaflets', 'upkeep'] as const).filter(job => {
    const remaining = remainingShift(job, input.weekday, input.seconds);
    return remaining > 0;
  });
  const selected: DailyChallenge[] = [];
  const push = (kind: ChallengeKind, target: string) => {
    const id = `${kind}:${target}`;
    if (!selected.some(c => c.id === id)) selected.push({ id, kind, target, done: false });
  };

  const shuffledPhotos = shuffled(photos, rng), shuffledJobs = shuffled(jobs, rng), shuffledVisits = shuffled(visits, rng);
  if (shuffledPhotos[0]) push('photo', shuffledPhotos[0]);
  if (shuffledJobs[0]) push('shift', shuffledJobs[0]);
  if (shuffledVisits[0]) push('visit', shuffledVisits[0]);
  const remainder = shuffled([
    ...shuffledPhotos.slice(1).map(target => ({ kind: 'photo' as const, target })),
    ...shuffledJobs.slice(1).map(target => ({ kind: 'shift' as const, target })),
    ...shuffledVisits.slice(1).map(target => ({ kind: 'visit' as const, target })),
  ], rng);
  for (const c of remainder) { if (selected.length >= 3) break; push(c.kind, c.target); }
  if (selected.length < 3) throw new RangeError('Denní výzvy potřebují alespoň tři dostupné cíle.');
  return { date: input.date, seed, challenges: selected };
}

function complete(state: MilestoneSave, kind: ChallengeKind, target: string): MilestoneSave {
  if (!state.daily) return state;
  let changed = false;
  const challenges = state.daily.challenges.map(c => {
    if (!c.done && c.kind === kind && c.target === target) { changed = true; return { ...c, done: true }; }
    return c;
  });
  return changed ? { ...state, daily: { ...state.daily, challenges } } : state;
}

export function recordShift(state: MilestoneSave, job: Job): MilestoneSave {
  return state.shifts.includes(job) ? state : { ...state, shifts: [...state.shifts, job] };
}

/** Starting an all-day shift is the daily objective; a badge is still earned only on completion. */
export function recordShiftStart(state: MilestoneSave, job: Job): MilestoneSave {
  return complete(state, 'shift', job);
}

export function recordPhoto(state: MilestoneSave, id: string): MilestoneSave {
  return complete(state, 'photo', id);
}

export function recordVisit(state: MilestoneSave, id: string): MilestoneSave {
  return complete(state, 'visit', id);
}

export function recordCareer(state: MilestoneSave, career: Career): MilestoneSave {
  return state.careers.includes(career) ? state : { ...state, careers: [...state.careers, career] };
}

export function recordSport(state: MilestoneSave, sport: string): MilestoneSave {
  if (!isId(sport) || state.sports.includes(sport)) return state;
  return { ...state, sports: [...state.sports, sport] };
}

export function seasonForMonth(month: number): Season {
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'autumn';
}

/** Only credible outdoor movement counts; callers reject teleports and god mode before passing distance. */
export function recordOutdoorTravel(state: MilestoneSave, season: Season, meters: number, atNight: boolean): MilestoneSave {
  if (!Number.isFinite(meters) || meters <= 0 || meters > 5) return state;
  let next = state;
  if (!state.seasons.includes(season)) {
    const total = state.seasonMeters[season] + meters;
    const seasonMeters = { ...state.seasonMeters, [season]: total };
    next = { ...next, seasonMeters,
      ...(total >= 250 ? { seasons: [...state.seasons, season] } : {}) };
  }
  if (atNight && !next.night) {
    const nightMeters = Math.min(1_000_000, next.nightMeters + meters);
    next = { ...next, nightMeters, night: nightMeters >= 100 };
  }
  return next;
}

export function seasonProgress(state: MilestoneSave, season: Season): number {
  return state.seasons.includes(season) ? 1 : Math.min(1, state.seasonMeters[season] / 250);
}

export function challengeProgress(board: DailyBoard | null): { done: number; total: number } {
  const total = board?.challenges.length ?? 3;
  return { done: board?.challenges.filter(c => c.done).length ?? 0, total };
}
