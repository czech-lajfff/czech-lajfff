import type { DroneVector } from './droneModel';

export const DRONE_RADIUS = 0.25;
export type TakeoffFailure = 'drone.takeoff.outdoors' | 'drone.takeoff.obstructed' | 'drone.takeoff.covered';
export interface DroneSurface { y: number; water: boolean }
export interface DroneHit { fraction: number; normal: DroneVector }
export interface DroneSpaceQueries {
  surface(x: number, z: number): DroneSurface;
  covered(position: DroneVector): boolean;
  sweep(from: DroneVector, to: DroneVector, radius: number): DroneHit | null;
  nearestShore(position: DroneVector, maxDistance: number): DroneVector | null;
}
export function canDroneTakeoff(position: DroneVector, outdoorsOnFoot: boolean, world: DroneSpaceQueries): TakeoffFailure | null {
  if (!outdoorsOnFoot) return 'drone.takeoff.outdoors';
  if (world.covered(position)) return 'drone.takeoff.covered';
  if (world.sweep(position, { ...position, y: position.y + 3 }, DRONE_RADIUS)) return 'drone.takeoff.obstructed';
  return null;
}
/** Continuous sweeps prevent tunnelling regardless of frame duration; remaining displacement slides along the surface. */
export function moveDroneSphere(position: DroneVector, displacement: DroneVector, world: DroneSpaceQueries): DroneVector {
  let p = { ...position }, remaining = { ...displacement };
  for (let i = 0; i < 3; i++) {
    if (Math.hypot(remaining.x, remaining.y, remaining.z) < 1e-8) break;
    const end = { x: p.x + remaining.x, y: p.y + remaining.y, z: p.z + remaining.z };
    const hit = world.sweep(p, end, DRONE_RADIUS);
    if (!hit) return end;
    const fraction = Math.max(0, Math.min(1, hit.fraction - 1e-5));
    p = { x: p.x + remaining.x * fraction, y: p.y + remaining.y * fraction, z: p.z + remaining.z * fraction };
    const length = Math.hypot(hit.normal.x, hit.normal.y, hit.normal.z);
    if (!Number.isFinite(length) || length < 1e-8) break;
    const n = { x: hit.normal.x / length, y: hit.normal.y / length, z: hit.normal.z / length };
    const left = 1 - fraction, dot = remaining.x * n.x + remaining.y * n.y + remaining.z * n.z;
    const into = Math.min(0, dot);
    remaining = { x: (remaining.x - into * n.x) * left, y: (remaining.y - into * n.y) * left, z: (remaining.z - into * n.z) * left };
  }
  return p;
}
export type DroneLanding = { kind: 'land'; position: DroneVector } | { kind: 'shore'; position: DroneVector } | { kind: 'lost' };
export function droneLanding(position: DroneVector, world: DroneSpaceQueries): DroneLanding {
  const ground = world.surface(position.x, position.z);
  if (!ground.water) return { kind: 'land', position: { x: position.x, y: ground.y, z: position.z } };
  const shore = world.nearestShore(position, 60);
  if (!shore || Math.hypot(shore.x - position.x, shore.z - position.z) > 60) return { kind: 'lost' };
  const surface = world.surface(shore.x, shore.z);
  return surface.water ? { kind: 'lost' } : { kind: 'shore', position: { x: shore.x, y: surface.y, z: shore.z } };
}
