/** Pocket stair proportions: all 287 treads are walkable, with one rise per tread. */
export const VIT_TOWER_STEPS = 287;
export const VIT_TOWER_GALLERY_HEIGHT = 56;
export const VIT_TOWER_TURNS = 5;
export const VIT_TOWER_RADIUS = 2.8;
export const VIT_TOWER_STAIR_WIDTH = 1.18;
export const VIT_TOWER_START_ANGLE = Math.PI;

export const VIT_TOWER_STEP_RISE = VIT_TOWER_GALLERY_HEIGHT / VIT_TOWER_STEPS;
export const VIT_TOWER_STEP_ANGLE = VIT_TOWER_TURNS * Math.PI * 2 / VIT_TOWER_STEPS;
export const VIT_TOWER_TOTAL_ANGLE = VIT_TOWER_STEP_ANGLE * VIT_TOWER_STEPS;

const TAU = Math.PI * 2;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Horní plocha stupně pod úhlem `progress`; každá deska i stoupá od i*rise k (i+1)*rise. */
const stepAtProgress = (progress: number) =>
  clamp(Math.ceil(progress / VIT_TOWER_STEP_ANGLE - 1e-8), 0, VIT_TOWER_STEPS);

/** Stair angle nearest the player's height; positions beyond either end clamp to a landing. */
export function vitTowerProgress(x: number, z: number, heightHint = 0): number {
  const raw = Math.atan2(z, x) - VIT_TOWER_START_ANGLE;
  let best = 0, bestScore = Infinity;
  for (let turn = -1; turn <= VIT_TOWER_TURNS + 1; turn++) {
    const candidate = raw + turn * TAU;
    const progress = clamp(candidate, 0, VIT_TOWER_TOTAL_ANGLE);
    const step = stepAtProgress(progress);
    const height = step * VIT_TOWER_STEP_RISE;
    const score = Math.abs(height - heightHint) + Math.abs(candidate - progress) * 0.1;
    if (score < bestScore) { bestScore = score; best = progress; }
  }
  return best;
}

/** Floor elevation at the player's position; current height distinguishes overlapping turns. */
export function vitTowerStepAt(x: number, z: number, heightHint = 0): number {
  return stepAtProgress(vitTowerProgress(x, z, heightHint));
}

export function vitTowerGroundAt(x: number, z: number, heightHint = 0): number {
  return vitTowerStepAt(x, z, heightHint) * VIT_TOWER_STEP_RISE;
}

/** Directed stair path angle in plan, clamped to the foot and gallery landings. */
export function vitTowerPathAngle(x: number, z: number, heightHint = 0): number {
  return VIT_TOWER_START_ANGLE + vitTowerProgress(x, z, heightHint);
}
