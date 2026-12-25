/** Clean camera-flight math shared by the title screen and its unit tests. */
export const TITLE_FLIGHT_DURATION_MS = 2400;

export interface FlightPoint {
  x: number;
  y: number;
  z: number;
}

const clamp01 = (value: number): number => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Keep the intro still on reduced-motion devices and the lowest quality preset. */
export function titleFlightAllowed(quality: string, reducedMotion: boolean): boolean {
  return !reducedMotion && quality !== 'low';
}

/** Cubic ease-in/out progress, clamped to the requested flight duration. */
export function titleFlightProgress(elapsedMs: number, durationMs = TITLE_FLIGHT_DURATION_MS): number {
  if (!(durationMs > 0)) return 1;
  const t = clamp01(elapsedMs / durationMs);
  return t * t * (3 - 2 * t);
}

/** Interpolate a camera point with a modest arc, avoiding a straight, ground-level cut across the city. */
export function titleFlightPosition(from: FlightPoint, to: FlightPoint, progress: number): FlightPoint {
  const t = clamp01(progress);
  if (t === 0) return { ...from };
  if (t === 1) return { ...to };
  const lift = Math.min(90, Math.max(36, Math.abs(to.y - from.y) * 0.14)) * Math.sin(Math.PI * t);
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t + lift,
    z: from.z + (to.z - from.z) * t,
  };
}

/** Panorama height above local ground: dense fog or low cloud cover brings the view closer to the city. */
export function titlePanoramaHeight(fog: number, cloud: number): number {
  const fogLayer = smoothstep(0.2, 0.75, clamp01(fog));
  const cloudLayer = smoothstep(0.62, 0.92, clamp01(cloud));
  const weather = Math.max(fogLayer, cloudLayer);
  return 300 - 225 * weather;
}
