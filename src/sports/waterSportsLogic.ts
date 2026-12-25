import { swimDrain } from '../player/swim';
import { swimSpeed } from '../player/skills';

export interface SwimOpponent {
  readonly id: string;
  /** Training points on the same fitness scale as the player. */
  readonly fitness: number;
}

/** Generic steady, fit and experienced paces; no real person or swimming club is represented. */
export const SWIM_OPPONENTS: readonly SwimOpponent[] = [
  { id: 'steady', fitness: 5_000 },
  { id: 'fit', fitness: 45_000 },
  { id: 'strong', fitness: 245_000 },
];

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Sustained lane speed including current; opponents fatigue using the same temperature and fitness curves. */
export function swimmerSpeed(fitness: number, stamina: number, current: number): number {
  return Math.max(0.2, swimSpeed(fitness, stamina) + clamp(current, -0.5, 0.5));
}

export function swimmerStamina(fitness: number, month: number, seconds: number): number {
  return clamp(1 - swimDrain(month, fitness) * Math.max(0, seconds), 0, 1);
}

/** Lido opening window from the published June–September schedule and Prague City Tourism hours. */
export function lidoOpen(month: number, weekday: number, seconds: number): boolean {
  if (month < 6 || month > 9 || weekday < 0 || weekday > 6 || !Number.isFinite(seconds)) return false;
  const weekend = weekday === 0 || weekday === 6;
  const opens = weekend ? 11 : 12;
  const closes = weekday === 5 || weekday === 6 ? 23.5 : 22;
  return seconds >= opens * 3600 && seconds < closes * 3600;
}

export const DIVE_BOARD = {
  halfWidth: 0.72,
  tip: -3.15,
  hinge: 0.5,
  rampTop: 2.05,
  rampFoot: 5.2,
  launch: -2.95,
  start: 1.65,
  entry: -5.7,
  minDepth: 2.5,
} as const;

export function diveBoardHeight(x: number, z: number, deck: number, foot: number, bend = 0): number | undefined {
  const b = DIVE_BOARD;
  if (Math.abs(x) > b.halfWidth || z < b.tip || z > b.rampFoot) return undefined;
  if (z <= b.hinge) return deck + (z - b.hinge) * bend;
  if (z <= b.rampTop) return deck;
  return deck + (foot - deck) * (z - b.rampTop) / (b.rampFoot - b.rampTop);
}

export type DiveForm = 'straight' | 'tuck' | 'pike';

/** Somersault rate from held controls: W forward, S backward; Space tuck, Shift pike. */
export function diveSpinRate(forward: boolean, backward: boolean, tuck: boolean, pike: boolean): number {
  const direction = Number(forward) - Number(backward);
  if (!direction) return 0;
  const rate = tuck ? 7.6 : pike ? 5.2 : 3.3;
  return direction * rate;
}

export interface DiveAssessment {
  readonly score: number;
  readonly impactAngleDeg: number;
  readonly rotations: number;
  /** Kinetic energy per unit mass (J/kg), not a body-mass estimate or a medical safety limit. */
  readonly splashEnergy: number;
  readonly splashRadius: number;
  readonly clean: boolean;
}

/** Scores vertical entry, completed rotations and actual velocity at water entry. */
export function assessDive(vx: number, vy: number, vz: number, rotation: number): DiveAssessment {
  const horizontal = Math.hypot(vx, vz);
  const downward = Math.max(0, -vy);
  const impactAngleDeg = Math.atan2(horizontal, Math.max(0.05, downward)) * 180 / Math.PI;
  const speedSq = vx * vx + vy * vy + vz * vz;
  const splashEnergy = Number.isFinite(speedSq) ? Math.max(0, speedSq * 0.5) : 0;
  const rotations = Number.isFinite(rotation) ? Math.abs(rotation) / (Math.PI * 2) : 0;
  const nearest = Math.round(rotations);
  const rotationError = Math.abs(rotations - nearest);
  const angleScore = clamp(100 * (1 - impactAngleDeg / 75), 0, 100);
  const rotationScore = rotations < 0.25 ? 55 : clamp(100 * (1 - rotationError * 2), 0, 100);
  const splashScore = clamp(100 - splashEnergy * 3, 0, 100);
  const score = Math.round(angleScore * 0.5 + rotationScore * 0.3 + splashScore * 0.2);
  return {
    score,
    impactAngleDeg,
    rotations,
    splashEnergy,
    splashRadius: clamp(0.22 + Math.sqrt(splashEnergy) * 0.16, 0.22, 2.2),
    clean: impactAngleDeg <= 25 && rotationError <= 0.22 && splashEnergy <= 26,
  };
}
