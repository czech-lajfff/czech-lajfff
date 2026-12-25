/** Pure, renderer-independent geometry and response for ground-vehicle collisions. */

export interface VehiclePose {
  x: number;
  z: number;
  heading: number;
}

export interface VehicleCapsule extends VehiclePose {
  /** Half length of the capsule centre line. */
  halfLength: number;
  /** Radius around the centre line. */
  radius: number;
  base?: number;
  height?: number;
  mass?: number;
}

export interface CollisionSegment {
  ax: number; az: number; bx: number; bz: number;
  base: number; top: number;
  /** Spodek a vršek na konci `b` u šikmých zdí (parapety mostů, rampy). */
  endBase?: number; topB?: number;
}

export interface CollisionCircle {
  x: number; z: number; radius: number;
  base: number; top: number;
}

export interface CapsuleContact {
  x: number; z: number;
  nx: number; nz: number;
  /** Penetration before the positional correction. */
  depth: number;
  /** Closest point on the obstacle. */
  obstacleX: number; obstacleZ: number;
}

export interface CapsuleResolution extends VehiclePose {
  hit: boolean;
  contact: CapsuleContact | null;
}

export interface CapsuleSweep extends VehiclePose {
  hit: boolean;
  /** Contact with the greatest incoming normal component over the sweep. */
  contact: CapsuleContact | null;
  capsuleIndex: number | null;
  capsulePoses: VehiclePose[];
  steps: number;
}

const EPS = 1e-8;
const SKIN = 0.002;

function forward(heading: number): [number, number] {
  return [Math.sin(heading), Math.cos(heading)];
}

function axis(pose: VehiclePose, halfLength: number): [number, number, number, number] {
  const [fx, fz] = forward(pose.heading);
  return [pose.x - fx * halfLength, pose.z - fz * halfLength, pose.x + fx * halfLength, pose.z + fz * halfLength];
}

function closestSegments(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): { ax: number; az: number; bx: number; bz: number } {
  // Closest points on two finite segments (the 2D form of the standard clamped projection).
  const ux = bx - ax, uz = bz - az, vx = dx - cx, vz = dz - cz, wx = ax - cx, wz = az - cz;
  const a = ux * ux + uz * uz, b = ux * vx + uz * vz, c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz, e = vx * wx + vz * wz;
  const den = a * c - b * b;
  let s = den > EPS ? (b * e - c * d) / den : 0;
  let t = den > EPS ? (a * e - b * d) / den : (c > EPS ? e / c : 0);
  s = Math.max(0, Math.min(1, s));
  t = c > EPS ? Math.max(0, Math.min(1, (b * s + e) / c)) : 0;
  s = a > EPS ? Math.max(0, Math.min(1, (b * t - d) / a)) : 0;
  return { ax: ax + ux * s, az: az + uz * s, bx: cx + vx * t, bz: cz + vz * t };
}

function contactNormal(
  px: number, pz: number, ox: number, oz: number,
  sx: number, sz: number, dx: number, dz: number,
): [number, number] {
  const x = px - ox, z = pz - oz, d = Math.hypot(x, z);
  if (d > 1e-6) return [x / d, z / d];
  const len = Math.hypot(dx, dz);
  if (len > 1e-6) {
    let nx = -dz / len, nz = dx / len;
    // Keep the normal pointing out of the obstacle, even when the centre line is exactly on it.
    if ((sx - ox) * nx + (sz - oz) * nz < 0) { nx = -nx; nz = -nz; }
    return [nx, nz];
  }
  return [1, 0];
}

function verticalOverlap(pose: VehicleCapsule, base: number, top: number): boolean {
  const bottom = pose.base ?? 0;
  return bottom + (pose.height ?? 2) > base && bottom < top;
}

/** Push a capsule out of wall segments and narrow circular obstacles. */
export function resolveCapsule(
  source: VehicleCapsule,
  segments: readonly CollisionSegment[],
  circles: readonly CollisionCircle[] = [],
  capsules: readonly VehicleCapsule[] = [],
  iterations = 6,
): CapsuleResolution {
  let x = source.x, z = source.z, hit = false;
  let contact: CapsuleContact | null = null;
  const heightPose = { ...source, x, z };
  for (let pass = 0; pass < iterations; pass++) {
    let moved = false;
    heightPose.x = x; heightPose.z = z;
    for (const s of segments) {
      if (!verticalOverlap(heightPose, Math.min(s.base, s.endBase ?? s.base), Math.max(s.top, s.topB ?? s.top))) continue;
      const [ax, az, bx, bz] = axis({ ...source, x, z }, source.halfLength);
      const q = closestSegments(ax, az, bx, bz, s.ax, s.az, s.bx, s.bz);
      const dx = q.ax - q.bx, dz = q.az - q.bz, d = Math.hypot(dx, dz), depth = source.radius - d;
      if (depth <= 1e-5) continue;
      if (s.endBase !== undefined) {
        // pod stoupající zdí mostu vůz projede, rozhoduje spodek v místě dotyku
        const t = Math.hypot(q.bx - s.ax, q.bz - s.az) / (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1);
        if ((source.base ?? 0) + (source.height ?? 2) < s.base + (s.endBase - s.base) * t) continue;
      }
      const [nx, nz] = contactNormal(q.ax, q.az, q.bx, q.bz, x, z, s.bx - s.ax, s.bz - s.az);
      const correction = Math.min(depth + SKIN, 0.8);
      x += nx * correction; z += nz * correction;
      contact = { x: q.ax, z: q.az, nx, nz, depth, obstacleX: q.bx, obstacleZ: q.bz };
      moved = hit = true;
    }
    for (const c of circles) {
      if (!verticalOverlap(heightPose, c.base, c.top)) continue;
      const [ax, az, bx, bz] = axis({ ...source, x, z }, source.halfLength);
      const t = Math.max(0, Math.min(1, ((c.x - ax) * (bx - ax) + (c.z - az) * (bz - az)) /
        ((bx - ax) ** 2 + (bz - az) ** 2 || 1)));
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      const dx = px - c.x, dz = pz - c.z, d = Math.hypot(dx, dz), depth = source.radius + c.radius - d;
      if (depth <= 1e-5) continue;
      const [nx, nz] = contactNormal(px, pz, c.x, c.z, x, z, bx - ax, bz - az);
      const correction = Math.min(depth + SKIN, 0.8);
      x += nx * correction; z += nz * correction;
      contact = { x: px, z: pz, nx, nz, depth, obstacleX: c.x + nx * c.radius, obstacleZ: c.z + nz * c.radius };
      moved = hit = true;
    }
    for (const obstacle of capsules) {
      const ob = obstacle.base ?? 0, oh = obstacle.height ?? 2;
      if (!verticalOverlap(heightPose, ob, ob + oh)) continue;
      const [ax, az, bx, bz] = axis({ ...source, x, z }, source.halfLength);
      const [cx, cz, dx, dz] = axis(obstacle, obstacle.halfLength);
      const q = closestSegments(ax, az, bx, bz, cx, cz, dx, dz);
      const ox = q.ax - q.bx, oz = q.az - q.bz, d = Math.hypot(ox, oz), depth = source.radius + obstacle.radius - d;
      if (depth <= 1e-5) continue;
      const [nx, nz] = contactNormal(q.ax, q.az, q.bx, q.bz, x, z, dx - cx, dz - cz);
      const correction = Math.min(depth + SKIN, 0.8);
      x += nx * correction; z += nz * correction;
      contact = { x: q.ax, z: q.az, nx, nz, depth,
        obstacleX: q.bx + nx * obstacle.radius, obstacleZ: q.bz + nz * obstacle.radius };
      moved = hit = true;
    }
    if (!moved) break;
  }
  return { x, z, heading: source.heading, hit, contact };
}

/** Swept, fixed-size substeps prevent fast vehicles crossing thin walls between frames. */
export function sweepCapsule(
  start: VehiclePose,
  end: VehiclePose,
  dimensions: Pick<VehicleCapsule, 'halfLength' | 'radius' | 'base' | 'height' | 'mass'>,
  segments: readonly CollisionSegment[],
  circles: readonly CollisionCircle[] = [],
  capsules: readonly VehicleCapsule[] = [],
  capsuleMasses: readonly number[] = [],
  maxTravel = 0.24,
  maxTurn = 0.045,
): CapsuleSweep {
  const dx = end.x - start.x, dz = end.z - start.z;
  let da = end.heading - start.heading;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const arc = Math.abs(da) * dimensions.halfLength;
  const steps = Math.max(1, Math.min(512, Math.max(Math.ceil(Math.max(Math.hypot(dx, dz), arc) / maxTravel), Math.ceil(Math.abs(da) / maxTurn))));
  let x = start.x, z = start.z, heading = start.heading, contact: CapsuleContact | null = null, capsuleIndex: number | null = null, strongest = 0;
  const capsulePoses = capsules.map(capsule => ({ x: capsule.x, z: capsule.z, heading: capsule.heading }));
  const sx = dx / steps, sz = dz / steps;
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    // Advance from the last resolved position; interpolating against the original endpoint would
    // let the next substep teleport through a wall after the first one was pushed back.
    const proposed = { x: x + sx, z: z + sz, heading: start.heading + da * f,
      halfLength: dimensions.halfLength, radius: dimensions.radius, base: dimensions.base, height: dimensions.height };
    const result = resolveCapsule(proposed, segments, circles);
    x = result.x; z = result.z; heading = proposed.heading;
    if (result.contact) {
      const into = -(sx * result.contact.nx + sz * result.contact.nz);
      if (into > strongest || !contact) { strongest = Math.max(0, into); contact = result.contact; capsuleIndex = null; }
    }
    for (let j = 0; j < capsules.length; j++) {
      const other = { ...capsules[j], ...capsulePoses[j] };
      const self = { ...proposed, x, z, heading };
      const pair = separateCapsules(self, other, dimensions.mass, capsuleMasses[j] ?? other.mass);
      if (!pair.hit || !pair.contact) continue;
      x = pair.a.x; z = pair.a.z; capsulePoses[j] = pair.b;
      const into = -(sx * pair.contact.nx + sz * pair.contact.nz);
      if (into > strongest || !contact) { strongest = Math.max(0, into); contact = pair.contact; capsuleIndex = j; }
    }
  }
  return { x, z, heading, hit: !!contact, contact, capsuleIndex, capsulePoses, steps };
}

export interface PairSeparation {
  a: VehiclePose;
  b: VehiclePose;
  hit: boolean;
  contact: CapsuleContact | null;
}

/** Separate two rounded vehicle outlines. The lighter one receives more of the correction. */
export function separateCapsules(a: VehicleCapsule, b: VehicleCapsule, massA = a.mass ?? 1400, massB = b.mass ?? 1400): PairSeparation {
  const aBase = a.base ?? 0, bBase = b.base ?? 0;
  if (aBase + (a.height ?? 2) <= bBase || bBase + (b.height ?? 2) <= aBase)
    return { a, b, hit: false, contact: null };
  const [ax, az, bx, bz] = axis(a, a.halfLength), [cx, cz, dx, dz] = axis(b, b.halfLength);
  const q = closestSegments(ax, az, bx, bz, cx, cz, dx, dz);
  const ox = q.ax - q.bx, oz = q.az - q.bz, d = Math.hypot(ox, oz), depth = a.radius + b.radius - d;
  if (depth <= 1e-5) return { a, b, hit: false, contact: null };
  const [nx, nz] = contactNormal(q.ax, q.az, q.bx, q.bz, a.x - b.x, a.z - b.z, dx - cx, dz - cz);
  const ia = 1 / Math.max(1, massA), ib = 1 / Math.max(1, massB), sum = ia + ib, correction = depth + SKIN;
  return {
    a: { x: a.x + nx * correction * ia / sum, z: a.z + nz * correction * ia / sum, heading: a.heading },
    b: { x: b.x - nx * correction * ib / sum, z: b.z - nz * correction * ib / sum, heading: b.heading },
    hit: true,
    contact: { x: q.ax, z: q.az, nx, nz, depth,
      obstacleX: q.bx + nx * b.radius, obstacleZ: q.bz + nz * b.radius },
  };
}

export interface ImpactVelocity {
  vx: number; vz: number;
  normalSpeed: number;
  impulse: number;
}

/** Normal energy is lost, while tangential movement is retained (and rebounds are deliberately mild). */
export function impactVelocity(vx: number, vz: number, nx: number, nz: number, mass: number, restitution = 0.06): ImpactVelocity {
  const normalSpeed = vx * nx + vz * nz;
  if (normalSpeed >= 0) return { vx, vz, normalSpeed: 0, impulse: 0 };
  const tangentX = vx - normalSpeed * nx, tangentZ = vz - normalSpeed * nz;
  const after = -normalSpeed * restitution;
  return {
    vx: tangentX * 0.98 + nx * after,
    vz: tangentZ * 0.98 + nz * after,
    normalSpeed: -normalSpeed,
    impulse: -normalSpeed * (1 + restitution) * Math.max(1, mass),
  };
}

/** One-dimensional perfectly inelastic impact along a known contact normal. */
export function pairImpactVelocity(
  va: { x: number; z: number }, b: { x: number; z: number }, nx: number, nz: number,
  massA: number, massB: number, restitution = 0.04,
): { a: { x: number; z: number }; b: { x: number; z: number }; normalSpeed: number } {
  const rel = (va.x - b.x) * nx + (va.z - b.z) * nz;
  if (rel >= 0) return { a: va, b, normalSpeed: 0 };
  const impulse = -(1 + restitution) * rel / (1 / Math.max(1, massA) + 1 / Math.max(1, massB));
  return {
    a: { x: va.x + impulse / massA * nx, z: va.z + impulse / massA * nz },
    b: { x: b.x - impulse / massB * nx, z: b.z - impulse / massB * nz },
    normalSpeed: -rel,
  };
}

/** Small angular impulse at a corner; centred impacts do not twist the body. */
export function cornerTurn(contact: CapsuleContact, pose: VehiclePose, halfLength: number, radius: number, impactSpeed: number): number {
  if (impactSpeed <= 0) return 0;
  const armX = contact.x - pose.x, armZ = contact.z - pose.z;
  const momentArm = armX * contact.nz - armZ * contact.nx;
  const length = halfLength * 2, width = radius * 2;
  const inertiaPerMass = Math.max(0.25, (length * length + width * width) / 12);
  return Math.max(-0.2, Math.min(0.2, momentArm * impactSpeed * 0.018 / inertiaPerMass));
}
