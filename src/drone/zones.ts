import { toLocal } from '../geo/proj';

/**
 * Zakázané prostory v dosahu mapy. Vrcholy jsou opsané z opatření obecné povahy ÚCL č. j. 12231-24-701 (LKP1),
 * 4066-26-701 (LKP329) a 4065-26-701 (LKP330), ověřeno 23. 12. 2026; zdroje v docs/DRONE.md.
 */
export type DroneZoneId = 'castle' | 'vltava' | 'dejvice';
type Dms = readonly [latMin: number, latSec: number, lonMin: number, lonSec: number];
export interface DroneZone { id: DroneZoneId; code: string; /** vrcholy v místních metrech */ points: readonly (readonly [number, number])[] }

// Všechny vrcholy leží na 50° s. š. a 14° v. d.
const local = ([latMin, latSec, lonMin, lonSec]: Dms): [number, number] =>
  toLocal(50 + latMin / 60 + latSec / 3600, 14 + lonMin / 60 + lonSec / 3600) as [number, number];
const zone = (id: DroneZoneId, code: string, points: readonly Dms[]): DroneZone => ({ id, code, points: points.map(local) });

export const DRONE_ZONES: readonly DroneZone[] = [
  zone('castle', 'LKP1', [[5, 52.95, 24, 37.57], [5, 36.64, 24, 57.42], [5, 15.8, 24, 35.16], [5, 2.5, 24, 30.96], [5, 18.04, 23, 14.45], [5, 39.4, 23, 17.77]]),
  zone('vltava', 'LKP329', [[5, 52.95, 24, 37.57], [5, 36.64, 24, 57.42], [5, 15.8, 24, 35.16], [5, 2.5, 24, 30.96], [5, 0.56, 24, 48.38], [5, 33.85, 25, 12.02], [5, 55.46, 24, 53.45]]),
  zone('dejvice', 'LKP330', [[6, 6.06, 23, 21.19], [6, 7.17, 23, 50.41], [5, 44.85, 23, 50.04], [5, 39.4, 23, 17.77]]),
];

/** Otevřená kategorie: nejvýš 120 m nad zemí (ÚCL). */
export const LEGAL_CEILING = 120;

function inside(points: DroneZone['points'], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, az] = points[i], [bx, bz] = points[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** Zóna, ve které bod leží; ve všech třech se nelétá už od země, výška proto nerozhoduje. */
export function droneZoneAt(x: number, z: number): DroneZone | null {
  return DRONE_ZONES.find(zone => inside(zone.points, x, z)) ?? null;
}

/** Vzdálenost k hranici nejbližší zóny v metrech; uvnitř 0. */
export function droneZoneDistance(x: number, z: number): number {
  if (droneZoneAt(x, z)) return 0;
  let best = Infinity;
  for (const { points } of DRONE_ZONES) for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, az] = points[j], [bx, bz] = points[i], dx = bx - ax, dz = bz - az;
    const f = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(ax + dx * f - x, az + dz * f - z));
  }
  return best;
}
