/** Pure movement helpers shared by the God-mode manifestations and their unit tests. */
export interface FollowPose { x: number; z: number; heading: number }
export interface FollowStep extends FollowPose { distance: number; walking: boolean }
export interface SoftObstacle { x: number; z: number; y: number; radius: number; trafficRadius?: number }

/** Plynulé zrychlení při velkém odstupu; v dosahu zůstává původní pomalá rychlost. */
export function catchUpSpeed(distance: number, nearSpeed: number, maxSpeed = 3, rampFrom = 8, rampTo = 42): number {
  if (!(distance > rampFrom) || maxSpeed <= nearSpeed) return nearSpeed;
  const t = Math.max(0, Math.min(1, (distance - rampFrom) / Math.max(1e-6, rampTo - rampFrom)));
  const eased = t * t * (3 - 2 * t);
  return nearSpeed + (maxSpeed - nearSpeed) * eased;
}

/** Walk towards a point while keeping a personal-space radius around it. */
export function stepFollower(pose: FollowPose, target: { x: number; z: number }, speed: number, stopDistance: number, dt: number): FollowStep {
  const dx = target.x - pose.x, dz = target.z - pose.z;
  const distance = Math.hypot(dx, dz);
  const travel = Math.min(Math.max(0, speed * Math.max(0, dt)), Math.max(0, distance - stopDistance));
  if (travel <= 1e-8 || distance <= 1e-8) return { ...pose, distance, walking: false };
  const heading = Math.atan2(dx, dz);
  return { x: pose.x + dx / distance * travel, z: pose.z + dz / distance * travel, heading, distance: distance - travel, walking: true };
}

/** Smoothly raise or lower a figure over a fixed duration without frame-rate dependent drift. */
export function transitionHeight(from: number, to: number, elapsed: number, duration: number): { y: number; done: boolean } {
  const t = duration <= 0 ? 1 : Math.max(0, Math.min(1, elapsed / duration));
  const eased = t * t * (3 - 2 * t);
  return { y: from + (to - from) * eased, done: t >= 1 };
}

export interface StatuePathPose { forward: number; y: number }

/**
 * Dráha mezi středem podstavce a mostovkou před ním. Nejprve postava při výšce římsy vykročí přes hranu; teprve
 * mimo půdorys se po čtvrtkruhovém oblouku snese na desku. Pro návrat se použije stejná funkce s převráceným t.
 */
export function statuePathPose(progress: number, pedestalY: number, deckY: number,
                              stepForward: number, arcForward: number, stepFraction = 0.32): StatuePathPose {
  const t = Math.max(0, Math.min(1, progress));
  if (t <= stepFraction) {
    const u = stepFraction > 0 ? t / stepFraction : 1;
    const eased = u * u * (3 - 2 * u);
    return { forward: stepForward * eased, y: pedestalY };
  }
  const u = (t - stepFraction) / (1 - stepFraction);
  const eased = u * u * (3 - 2 * u);
  const angle = eased * Math.PI / 2;
  return {
    forward: stepForward + arcForward * Math.sin(angle),
    y: deckY + (pedestalY - deckY) * Math.cos(angle),
  };
}

/** A soft avoidance displacement for a walker outside an obstacle's clearance radius. */
export function avoidPoint(point: { x: number; z: number }, obstacle: { x: number; z: number; radius: number }, clearance: number): { x: number; z: number; distance: number } {
  const dx = point.x - obstacle.x, dz = point.z - obstacle.z;
  const distance = Math.hypot(dx, dz);
  const push = Math.max(0, obstacle.radius + clearance - distance);
  if (push <= 0) return { x: point.x, z: point.z, distance };
  // Coincident points use a deterministic north-west escape instead of producing NaNs.
  const inv = distance > 1e-8 ? 1 / distance : Math.SQRT1_2;
  const nx = distance > 1e-8 ? dx * inv : -Math.SQRT1_2;
  const nz = distance > 1e-8 ? dz * inv : -Math.SQRT1_2;
  return { x: point.x + nx * push, z: point.z + nz * push, distance };
}
