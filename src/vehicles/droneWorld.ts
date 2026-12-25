import type { Collision } from '../world/Collision';
import type { Terrain } from '../world/Terrain';
import type { DroneVector } from './droneModel';
import type { DroneHit, DroneSpaceQueries } from './droneSpace';

/** Adapts the loaded terrain, collision geometry and bridge decks to the flight controller. */
export function droneWorld(collision: Collision, terrain: Terrain): DroneSpaceQueries {
  const surface = (x: number, z: number) => {
    const ground = collision.groundAt(x, z);
    return { y: ground.y, water: ground.water || (terrain.isWater(x, z) && ground.bridge === false) };
  };
  return {
    surface,
    covered(position) {
      const deck = collision.bridges.deckAt(position.x, position.z);
      const roof = collision.buildingSurfaceAt(position.x, position.z);
      return (deck !== null && deck > position.y) || (roof !== undefined && roof > position.y);
    },
    sweep(from, to, radius): DroneHit | null {
      const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
      const length = Math.hypot(dx, dy, dz);
      if (length === 0) return null;
      const steps = Math.max(1, Math.ceil(length / Math.max(0.05, radius * 0.5)));
      let previous = from;
      for (let i = 1; i <= steps; i++) {
        const fraction = i / steps;
        const p = { x: from.x + dx * fraction, y: from.y + dy * fraction, z: from.z + dz * fraction };
        const wall = collision.resolve(p.x, p.z, radius, p.y - radius, radius * 2);
        if (wall.hit) return { fraction: (i - 1) / steps, normal: { x: wall.nx, y: 0, z: wall.nz } };
        const ray = collision.rayDistance3d(previous.x, previous.y, previous.z, p.x, p.y, p.z);
        if (ray !== null) return { fraction: (i - 1) / steps, normal: { x: -dx / length, y: -dy / length, z: -dz / length } };
        const ground = collision.groundAt(p.x, p.z, p.y - radius);
        if (p.y - radius < ground.y) return { fraction: (i - 1) / steps, normal: { x: 0, y: 1, z: 0 } };
        const deck = collision.bridges.deckAt(p.x, p.z);
        if (deck !== null && previous.y + radius < deck && p.y + radius >= deck) {
          return { fraction: (i - 1) / steps, normal: { x: 0, y: -1, z: 0 } };
        }
        previous = p;
      }
      return null;
    },
    nearestShore(position: DroneVector, maxDistance: number): DroneVector | null {
      for (let d = 1; d <= maxDistance; d++) {
        const count = Math.max(8, Math.ceil(d * Math.PI * 2));
        for (let i = 0; i < count; i++) {
          const a = i * Math.PI * 2 / count, x = position.x + Math.cos(a) * d, z = position.z + Math.sin(a) * d;
          const ground = surface(x, z);
          if (ground.water === false && collision.inside(x, z, ground.y + 0.5) === false && collision.resolve(x, z, 0.3, ground.y, 0.6).hit === false) return { x, y: ground.y, z };
        }
      }
      return null;
    },
  };
}
