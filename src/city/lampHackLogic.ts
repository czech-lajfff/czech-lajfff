/** Pure, deterministic rules for the fictional lamp-control puzzle in the sports mode. */

export const LAMP_HACK_RANGE = 30;
export const LAMP_HACK_DURATION = 60;
const LAMP_PUZZLE_SYMBOLS = 4;
const LAMP_PUZZLE_LENGTH = 3;
/** Slow, symmetrical pulse used for the fictional blinking effect, not a strobe. */
export function lampBlinkOn(startedAt: number, now: number, halfPeriod = 0.65): boolean {
  return Math.floor((now - startedAt) / halfPeriod) % 2 === 0;
}

export interface LampTarget {
  id: string;
  x: number;
  z: number;
  enabled: boolean;
  remaining: number;
  busy: boolean;
}

/** Stable, simple PRNG: puzzle layout never changes when the phone is refreshed or translated. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function lampPuzzleSeed(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return hash >>> 0;
}

/** The target sequence is fictional: no real access codes or bypass methods are modelled. */
export function lampPuzzle(seed: number, length = LAMP_PUZZLE_LENGTH): number[] {
  const next = random(seed);
  return Array.from({ length }, () => Math.floor(next() * LAMP_PUZZLE_SYMBOLS));
}

export function matchesLampPuzzle(expected: readonly number[], answer: readonly number[]): boolean {
  return expected.length === answer.length && expected.every((value, index) => value === answer[index]);
}

/** Keep devices in range, with a clear horizontal line of sight; exactly 30 m is included. */
export function visibleLampTargets(
  targets: readonly LampTarget[], x: number, z: number,
  canSee: (target: LampTarget) => boolean,
  radius = LAMP_HACK_RANGE,
): LampTarget[] {
  return targets
    .filter((target) => Math.hypot(target.x - x, target.z - z) <= radius && canSee(target))
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) || a.id.localeCompare(b.id));
}
