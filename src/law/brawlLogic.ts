import type { IncidentRole } from './wanted';

export const BRAWL_PUNCH_RANGE = 1.9;
export const BRAWL_BREAK_RANGE = 8;
export const BRAWL_WITNESS_RANGE = 24;
export const BRAWL_WITNESS_LIMIT = 24;
export const BRAWL_KNOCKDOWN_SECONDS = 2.8;
export const BRAWL_PUNCH_SECONDS = 0.52;
export const BRAWL_GUARD_SECONDS = 0.68;
export const BRAWL_COUNTER_DELAY = 1.05;

export type BystanderReaction = 'flee' | 'call' | 'film' | 'watch';

export interface FightPoint {
  x: number;
  y: number;
  z: number;
}

export interface FightCandidate extends FightPoint {
  id: number;
  available: boolean;
}

export interface Fighter extends FightPoint {
  heading: number;
}

const skillRank = (points: number): number => 1 + Math.sqrt(Math.max(0, Number.isFinite(points) ? points : 0) / 5000);
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/** Nearest eligible adult in front of the player; dogs and children are excluded by the caller. */
export function chooseFightTarget<T extends FightCandidate>(player: Fighter, people: readonly T[], range = BRAWL_PUNCH_RANGE): T | null {
  const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
  const minForward = Math.cos(Math.PI * 0.58);
  let best: T | null = null, bestD2 = range * range;
  for (const person of people) {
    if (!person.available || Math.abs(person.y - player.y) > 1.8) continue;
    const dx = person.x - player.x, dz = person.z - player.z, d2 = dx * dx + dz * dz;
    if (d2 < 0.01 || d2 > bestD2) continue;
    const distance = Math.sqrt(d2);
    if ((dx * fx + dz * fz) / distance < minForward) continue;
    best = person;
    bestD2 = d2;
  }
  return best;
}

/** Modest benefit from boxing and strength training; stamina, rather than health, limits each exchange. */
export function punchCost(boxing: number, strength: number): number {
  const practice = skillRank(boxing) - 1, power = skillRank(strength) - 1;
  return clamp(0.17 - practice * 0.005 - power * 0.003, 0.1, 0.17);
}

/** A few clean hits can tire an adult enough to fall briefly; no lethal or lasting damage is modelled. */
export function punchImpact(boxing: number, strength: number): number {
  const practice = skillRank(boxing) - 1, power = skillRank(strength) - 1;
  return clamp(0.34 + practice * 0.018 + power * 0.012, 0.34, 0.52);
}

export function counterCost(blocked: boolean): number {
  return blocked ? 0.025 : 0.12;
}

/** A collision while sprinting can provoke a rare first strike; the player is then treated as defending. */
export function startsDefensiveFight(input: {
  enabled: boolean;
  assertive: boolean;
  speed: number;
  distance: number;
  height: number;
  cooldown: number;
}): boolean {
  return input.enabled && input.assertive && input.speed >= 5 && input.distance <= 0.9
    && input.height <= 1.8 && input.cooldown <= 0;
}

/** Deterministic temperament from the pedestrian's stable seed. */
export function assertiveTemperament(seed: number): boolean {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h = (h ^ (h >>> 16)) >>> 0;
  return h % 23 === 0;
}

export function shouldBreakFight(distance: number, hasLineOfSight: boolean): boolean {
  return !Number.isFinite(distance) || distance > BRAWL_BREAK_RANGE || !hasLineOfSight;
}

export function fleeingDirection(tx: number, tz: number, awayX: number, awayZ: number): -1 | 1 {
  return tx * awayX + tz * awayZ >= 0 ? 1 : -1;
}

/** For the wanted meter this is a game role, not a finding of legal guilt or self-defence. */
export function playerRole(firstActor: 'player' | 'pedestrian'): IncidentRole {
  return firstActor === 'player' ? 'initiator' : 'defender';
}
