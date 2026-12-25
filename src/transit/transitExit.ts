import type { Bore } from '../roads/tunnels';
import type { Collision } from '../world/Collision';
import { vehicleExit } from '../vehicles/vehicleExit';

type TransitCollision = Pick<Collision, 'groundAt' | 'inside' | 'resolve' | 'blocksExit' | 'freeSpot'>;
export interface TransitExitSpot { x: number; z: number; yHint: number; swim: boolean }

/** Šířka vozu MHD při hledání místa na chodníku/nástupišti; stejná jako u řidiče tramvaje. */
export const TRANSIT_EXIT_RADIUS = 1.8;

/** Výstup z tramvaje, autobusu či vlaku na stranu dveří (vpravo = otočení o π), na stejné výškové vrstvě. */
export function transitVehicleExit(
  collision: TransitCollision, pos: { x: number; y: number; z: number }, heading: number, bore?: Bore,
  radius = TRANSIT_EXIT_RADIUS,
): TransitExitSpot | null {
  return vehicleExit(collision, pos, heading + Math.PI, radius, false, bore);
}

/** kam až se od vozu hledá chodník a jaký zbude odstup od obrubníku (m) */
const WALK_REACH = 14, WALK_STEP = 0.25, KERB = 0.45;

/**
 * Výstup z tramvaje, autobusu a trolejbusu na nástupiště nebo chodník vpravo od vozu, ne do jízdního pruhu mezi auta.
 * `road` = leží bod na vozovce (s okrajem v m)? Null = chodník v dosahu není, platí obecný výstup vedle vozu.
 */
export function transitWalkExit(
  collision: Pick<Collision, 'groundAt' | 'inside' | 'resolve' | 'blocksExit'>, pos: { x: number; y: number; z: number }, heading: number, road: (x: number, z: number, margin: number) => boolean,
): TransitExitSpot | null {
  const rx = -Math.cos(heading), rz = Math.sin(heading), fx = Math.sin(heading), fz = Math.cos(heading);
  for (let v = TRANSIT_EXIT_RADIUS; v <= WALK_REACH; v += WALK_STEP) for (const f of [0, 1.5, -1.5, 3, -3]) {
    const x = pos.x + rx * v + fx * f, z = pos.z + rz * v + fz * f;
    if (road(x, z, KERB)) continue;
    const g = collision.groundAt(x, z, pos.y);
    if (g.water || Math.abs(g.y - pos.y) > 1.2 || collision.inside(x, z, g.y + 0.5) || collision.resolve(x, z, 0.4, g.y, 1.8).hit) continue;
    if (collision.blocksExit({ x: pos.x + fx * f, y: pos.y, z: pos.z + fz * f }, { x, y: g.y, z })) continue;
    return { x, z, yHint: pos.y, swim: false };
  }
  return null;
}

/** Nejspolehlivější tubus, ve kterém bod leží (pro výstup neztratit podzemní patro). */
export function transitBoreAt(bores: readonly Bore[] | undefined, x: number, z: number): Bore | undefined {
  for (const bore of bores ?? []) {
    const contact = bore.contact(x, z, 0.35);
    if (contact && !contact.hit) return bore;
  }
  return undefined;
}

/** Přívoz vystupuje na břeh z přístaviště; GTFS bod může ležet v mokré buňce. */
export function transitShoreExit(collision: TransitCollision, x: number, z: number): TransitExitSpot | null {
  const free = collision.freeSpot(x, z, 0.5, 28) ?? collision.freeSpot(x, z, 0.4, 80);
  if (!free) return null;
  const g = collision.groundAt(free.x, free.z);
  if (g.water || collision.inside(free.x, free.z, g.y + 0.5) || collision.resolve(free.x, free.z, 0.4, g.y, 1.8).hit) return null;
  return { x: free.x, z: free.z, yHint: g.y, swim: false };
}
