import { pragueOffset } from '../core/GameTime';
import { checkout, type SavedStay } from '../activities/lodgingLogic';

const HOUR_MS = 3_600_000, DAY_MS = 86_400_000;

/** Pražský občanský čas na okamžik UTC; plán se vyhýbá hodině, která při změně času chybí nebo se opakuje. */
export function pragueInstant(day: number, seconds: number): number {
  const localMs = day * DAY_MS + seconds * 1000;
  let utcMs = localMs - HOUR_MS;
  for (let i = 0; i < 4; i++) utcMs = localMs - pragueOffset(utcMs);
  return utcMs;
}

export function roomCheckoutMs(stay: Pick<SavedStay, 'day' | 'nights' | 'kind'>): number {
  const localMs = checkout(stay.day, stay.nights, stay.kind) * 1000;
  return localMs - pragueOffset(localMs);
}
