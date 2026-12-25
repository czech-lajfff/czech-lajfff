export interface PhotoPoint {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface CameraAim {
  position: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
}

/** Find the best active animal target under the camera reticle. */
export function bestPhotoPoint<T extends PhotoPoint>(
  points: readonly T[],
  camera: CameraAim,
  maxDistance = 60,
): T | null {
  const { x: px, y: py, z: pz } = camera.position;
  const dir = camera.direction;
  const dirLength = Math.hypot(dir.x, dir.y, dir.z);
  if (!Number.isFinite(dirLength) || dirLength < 1e-8 || !Number.isFinite(maxDistance) || maxDistance <= 0) return null;
  const dx = dir.x / dirLength, dy = dir.y / dirLength, dz = dir.z / dirLength;
  let best: T | null = null, bestScore = Infinity;
  for (const point of points) {
    const tx = point.x - px, ty = point.y - py, tz = point.z - pz;
    const distance = Math.hypot(tx, ty, tz);
    if (!Number.isFinite(distance) || distance < 1.5 || distance > maxDistance) continue;
    const cosine = Math.max(-1, Math.min(1, (tx * dx + ty * dy + tz * dz) / distance));
    const angle = Math.acos(cosine);
    const tolerance = Math.max(0.08, Math.min(0.22, 6 / distance));
    if (angle > tolerance) continue;
    const score = angle / tolerance + distance / maxDistance;
    if (score < bestScore) { best = point; bestScore = score; }
  }
  return best;
}

/** Accept only known species IDs when reading an older or edited local save. */
export function sanitizeAtlasFinds(value: unknown, allowed: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === 'string' && allowed.has(id)))];
}
