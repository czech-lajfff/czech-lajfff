/** Pure camera-arm tests against a 3D frustum footprint and simple oriented volumes. */
export interface CameraPoint { x: number; y: number; z: number }
export interface CameraBox {
  x: number; y: number; z: number;
  heading: number;
  length: number; width: number;
  bottom: number; top: number;
}
export interface CameraBasis {
  /** Unit vector from the look target towards the camera. */
  orbit: CameraPoint;
  /** Camera-local forward, right and up directions. */
  forward: CameraPoint;
  right: CameraPoint;
  up: CameraPoint;
}

const dot = (a: CameraPoint, b: CameraPoint): number => a.x * b.x + a.y * b.y + a.z * b.z;
const length = (a: CameraPoint): number => Math.hypot(a.x, a.y, a.z);

/** Closest 3D hit of a ray segment against an oriented, vertical box. */
export function cameraBoxHitDistance(from: CameraPoint, to: CameraPoint, box: CameraBox, padding = 0.12): number | null {
  const c = Math.sin(box.heading), s = Math.cos(box.heading);
  const toLocal = (p: CameraPoint) => {
    const dx = p.x - box.x, dz = p.z - box.z;
    return { along: dx * c + dz * s, side: dx * s - dz * c, y: p.y };
  };
  const a = toLocal(from), b = toLocal(to);
  const d = { along: b.along - a.along, side: b.side - a.side, y: b.y - a.y };
  let lo = 0, hi = 1;
  const slab = (origin: number, delta: number, min: number, max: number): boolean => {
    if (Math.abs(delta) < 1e-10) return origin >= min && origin <= max;
    let enter = (min - origin) / delta, exit = (max - origin) / delta;
    if (enter > exit) [enter, exit] = [exit, enter];
    lo = Math.max(lo, enter);
    hi = Math.min(hi, exit);
    return lo <= hi;
  };
  if (!slab(a.along, d.along, -box.length / 2 - padding, box.length / 2 + padding) ||
      !slab(a.side, d.side, -box.width / 2 - padding, box.width / 2 + padding) ||
      !slab(a.y, d.y, box.bottom - padding, box.top + padding) || hi < 0 || lo > 1) return null;
  const t = Math.max(0, lo);
  return length({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }) * t;
}

/**
 * Podíl použitelného paprsku k hrubé obálce předmětu. Je-li ohnisko už uvnitř
 * obálky (např. otevřený stánek), nesmí nulový vstupní průsečík přilepit
 * kameru k postavě; kamera sama ale musí být mimo obálku.
 */
export function cameraBoxClearFraction(from: CameraPoint, to: CameraPoint, box: CameraBox): number {
  const startsInside = cameraBoxHitDistance(from, from, box) !== null;
  if (startsInside) return cameraBoxHitDistance(to, to, box) === null ? 1 : 0;
  const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  const hit = cameraBoxHitDistance(from, to, box);
  return hit === null || length < 1e-8 ? 1 : Math.max(0, (hit - 0.12) / length);
}

/**
 * Returns the greatest safe orbit distance so every corner and the centre of the camera's near plane
 * remain in front of an obstruction. The ray callback must return 3D metres from `from`, or null.
 */
export function cameraArmLimit(
  eye: CameraPoint,
  basis: CameraBasis,
  desired: number,
  fovDegrees: number,
  aspect: number,
  near: number,
  rayDistance: (from: CameraPoint, to: CameraPoint) => number | null,
  boxes: readonly CameraBox[] = [],
  clearance = 0.12,
  verticalLift = 0,
): number {
  const halfH = Math.tan(fovDegrees * Math.PI / 360) * near;
  const halfW = halfH * aspect;
  const corners: readonly [number, number][] = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  let limit = desired;
  for (const [sx, sy] of corners) {
    const end = {
      x: eye.x + basis.orbit.x * desired + basis.forward.x * near + basis.right.x * halfW * sx + basis.up.x * halfH * sy,
      y: eye.y + basis.orbit.y * desired + basis.forward.y * near + basis.right.y * halfW * sx + basis.up.y * halfH * sy + verticalLift,
      z: eye.z + basis.orbit.z * desired + basis.forward.z * near + basis.right.z * halfW * sx + basis.up.z * halfH * sy,
    };
    const rayLength = length({ x: end.x - eye.x, y: end.y - eye.y, z: end.z - eye.z });
    let hit = rayDistance(eye, end);
    for (const box of boxes) {
      const boxHit = cameraBoxHitDistance(eye, end, box);
      if (boxHit !== null && (hit === null || boxHit < hit)) hit = boxHit;
    }
    if (hit === null) continue;
    const t = Math.max(0, Math.min(1, hit / (rayLength || 1)));
    // Project the near-plane hit onto the orbit axis and undo the small lift when solving for arm length.
    const projected = dot({ x: end.x - eye.x, y: end.y - eye.y, z: end.z - eye.z }, basis.orbit);
    limit = Math.min(limit, Math.max(0, projected * t + near - verticalLift * basis.orbit.y - clearance));
  }
  return limit;
}
