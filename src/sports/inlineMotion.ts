import type { RoadRec } from '../data/types';

/** OSM ways that form the mapped shared paths beside the Troja canoe course (snapshot bundled with the world). */
export const TROJA_INLINE_WAYS = new Set([28486667, 1003094126, 114924907, 114924932, 114924961, 310917823, 310917824, 989856211, 1201246598, 25464516]);

export interface InlineWeather {
  temp: number;
  rain: number;
  snow: number;
  wet: number;
  snowCover: number;
}

export interface InlineDrive {
  /** Target ground speed; direction comes from the control stick. */
  speed: number;
  /** Exponential response in s⁻¹, used by the player's fixed-step controller. */
  response: number;
}

const SKATABLE_HIGHWAYS = new Set(['cycleway', 'footway', 'path', 'pedestrian']);

function segmentDistanceSq(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, lenSq = dx * dx + dz * dz;
  const u = lenSq ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lenSq)) : 0;
  return (x - ax - dx * u) ** 2 + (z - az - dz * u) ** 2;
}

/** True only on the OSM-mapped pedestrian/cycle paths around the publicly described Troja course. */
export function onTrojaInlineTrail(x: number, z: number, roads: readonly Pick<RoadRec, 'id' | 'p' | 't' | 'w'>[]): boolean {
  for (const road of roads) {
    if (!TROJA_INLINE_WAYS.has(road.id) || !SKATABLE_HIGHWAYS.has(road.t) || road.p.length < 4) continue;
    const limit = Math.max(1.1, Math.min(3.4, road.w * 0.5 + 0.3));
    const limitSq = limit * limit;
    for (let i = 2; i < road.p.length; i += 2) {
      if (segmentDistanceSq(x, z, road.p[i - 2], road.p[i - 1], road.p[i], road.p[i + 1]) <= limitSq) return true;
    }
  }
  return false;
}

/** Rain, lingering surface water, snow and near-freezing temperatures make an outdoor wheel path unsafe. */
export function inlineWeatherSafe(w: InlineWeather): boolean {
  return Number.isFinite(w.temp) && Number.isFinite(w.rain) && Number.isFinite(w.snow)
    && Number.isFinite(w.wet) && Number.isFinite(w.snowCover)
    && w.temp > 2 && w.rain < 0.05 && w.snow < 0.05 && w.wet < 0.2 && w.snowCover < 0.03;
}

/** In-line rolling, reverse skating and a progressive wheel brake; speeds are m/s. */
export function inlineDrive(forward: number, sprint: boolean, brake: boolean, moving: boolean): InlineDrive {
  if (brake) return { speed: 0, response: 2.4 };
  if (!moving) return { speed: 0, response: 0.42 };
  if (forward < -0.1) return { speed: 2.4, response: 1.25 };
  return { speed: sprint ? 6.2 : 4.8, response: 1.25 };
}
