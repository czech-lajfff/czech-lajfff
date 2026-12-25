import { inPositionLimit } from '../geo/limits';
import type { SportResult } from '../missions/sportRun';

export interface SportRecords {
  readonly routeTimes: Readonly<Record<string, number>>; // sekundy, méně je lépe
  readonly disciplineScores: Readonly<Record<string, number>>; // body, více je lépe
  readonly routeGhosts: Readonly<Record<string, SportGhost>>;
}

/** Local personal-best ghost: flat time/x/y/z tuples, sampled at one-second intervals. */
export interface SportGhost {
  readonly seconds: number;
  readonly samples: readonly number[];
  readonly splits: readonly { readonly distanceMeters: number; readonly seconds: number }[];
}

const isObject = (raw: unknown): raw is Record<string, unknown> => !!raw && typeof raw === 'object' && !Array.isArray(raw);
const validId = (id: string) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id);
const validTime = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const validScore = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

function readEntries(raw: unknown, valid: (n: unknown) => n is number): Record<string, number> {
  const entries: [string, number][] = [];
  if (isObject(raw)) {
    for (const [id, n] of Object.entries(raw)) if (validId(id) && valid(n)) entries.push([id, n]);
  }
  return Object.fromEntries(entries);
}

function readGhost(raw: unknown, recordSeconds: number): SportGhost | null {
  if (!isObject(raw) || !validTime(raw.seconds) || raw.seconds !== recordSeconds || !Array.isArray(raw.samples) ||
      raw.samples.length < 8 || raw.samples.length > 9604 || raw.samples.length % 4 !== 0 || !Array.isArray(raw.splits) || raw.splits.length > 100)
    return null;
  const samples = raw.samples;
  let prior = -1;
  for (let i = 0; i < samples.length; i += 4) {
    const [seconds, x, y, z] = samples.slice(i, i + 4);
    if (![seconds, x, y, z].every(Number.isFinite) || seconds < 0 || seconds > recordSeconds || seconds <= prior ||
        !inPositionLimit(x, z) || y < -100 || y > 500) return null;
    prior = seconds;
  }
  const splits: { distanceMeters: number; seconds: number }[] = [];
  let priorDistance = 0, priorTime = 0;
  for (const split of raw.splits) {
    if (!isObject(split) || typeof split.distanceMeters !== 'number' || typeof split.seconds !== 'number' ||
        !Number.isFinite(split.distanceMeters) || !Number.isFinite(split.seconds) || split.distanceMeters <= priorDistance ||
        split.seconds <= priorTime || split.seconds >= recordSeconds) return null;
    splits.push({ distanceMeters: split.distanceMeters, seconds: split.seconds });
    priorDistance = split.distanceMeters;
    priorTime = split.seconds;
  }
  return { seconds: recordSeconds, samples: [...samples], splits };
}

/** Aditivní migrace: starší uložení bez pole začíná s prázdnými tabulkami. */
export function readSportRecords(raw?: unknown): SportRecords {
  const fields = isObject(raw) ? raw : {};
  const routeTimes = readEntries(fields.routeTimes, validTime);
  const routeGhosts: Record<string, SportGhost> = {};
  if (isObject(fields.routeGhosts)) for (const [id, ghost] of Object.entries(fields.routeGhosts)) {
    if (!validId(id) || !Object.hasOwn(routeTimes, id)) continue;
    const clean = readGhost(ghost, routeTimes[id]);
    if (clean) routeGhosts[id] = clean;
  }
  return {
    routeTimes,
    disciplineScores: readEntries(fields.disciplineScores, validScore),
    routeGhosts,
  };
}

export function recordSportResult(records: SportRecords, result: SportResult): SportRecords {
  const { routeId, discipline, seconds, score } = result;
  if (!validId(routeId) || !validId(discipline) || !validTime(seconds) || !validScore(score)) return records;
  const times = records.routeTimes, scores = records.disciplineScores;
  const isNewBest = result.recordTime !== false && (!Object.hasOwn(times, routeId) || seconds < times[routeId]);
  const routeGhosts = isNewBest && Object.hasOwn(records.routeGhosts, routeId)
    ? Object.fromEntries(Object.entries(records.routeGhosts).filter(([id]) => id !== routeId)) : records.routeGhosts;
  return {
    routeTimes: isNewBest ? { ...times, [routeId]: seconds } : times,
    disciplineScores: !Object.hasOwn(scores, discipline) || score > scores[discipline] ? { ...scores, [discipline]: score } : scores,
    routeGhosts,
  };
}

/** A ghost may only accompany the matching saved best; it cannot overwrite a faster run. */
export function recordSportGhost(records: SportRecords, routeId: string, ghost: SportGhost): SportRecords {
  if (!validId(routeId) || !Object.hasOwn(records.routeTimes, routeId)) return records;
  const clean = readGhost(ghost, records.routeTimes[routeId]);
  if (!clean) return records;
  return { ...records, routeGhosts: { ...records.routeGhosts, [routeId]: clean } };
}
