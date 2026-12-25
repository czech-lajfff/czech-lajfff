import type { Point } from './MissionRunner';
import { distance2D } from '../core/util';

const EXIT_SPEED = 0.8;
const EXIT_RADIUS = 30;
const PATIENT_RADIUS = 24;
const AMBULANCE_RADIUS = 45;

/** Délka nosítek a mezera za zádí sanitky (délka vozu 5,9 m). */
const REAR = 4.3;
/** Pacient je u zadních dveří, když je střed nosítek do této vzdálenosti od místa nakládky. */
export const LOADING_RADIUS = 2.2;

/** Vystoupit lze jen ze zastaveného vozu u místa, kde se pracuje pěšky (pacient, příjem). */
export function canExitForEms(speed: number, vehicle: Point, place: Point): boolean {
  return Number.isFinite(speed) && Math.abs(speed) < EXIT_SPEED && distance2D(vehicle, place) <= EXIT_RADIUS;
}

/** Pěší část drží posádku u pacienta nebo u vlastní sanitky. */
export function canContinueEmsOnFoot(player: Point, patient: Point, ambulance: Point): boolean {
  return distance2D(player, patient) <= PATIENT_RADIUS || distance2D(player, ambulance) <= AMBULANCE_RADIUS;
}

/** Délka paprsku k nejbližší stěně z bodu (x, z) k bodu (x1, z1). */
type Ray = (x: number, z: number, x1: number, z1: number) => number;
export interface Entrance { readonly wall: Point; readonly desk: Point; /** směr od stěny ven, (sin h, cos h) */ readonly heading: number }
const FACE = 1.6, DOOR_REACH = 26;

/** Nejbližší rovná stěna v dohledu: vchod příjmu a místo zdravotníka před ním. Rovnost ověří dva souběžné paprsky. */
export function findEntrance(from: Point, ray: Ray, usable: (p: Point) => boolean): Entrance | null {
  let best: Entrance | null = null, shortest = Infinity;
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24, sx = Math.sin(a), sz = Math.cos(a);
    const cast = (side: number) => {
      const x = from.x + sz * side, z = from.z - sx * side;
      return ray(x, z, x + sx * DOOR_REACH, z + sz * DOOR_REACH);
    };
    const d = cast(0);
    if (d < 4 || d > DOOR_REACH - 0.1 || d >= shortest) continue;
    if (Math.abs(cast(FACE) - d) > 0.45 || Math.abs(cast(-FACE) - d) > 0.45) continue;
    const wall = { x: from.x + sx * d, z: from.z + sz * d }, tilt = Math.atan2(cast(FACE) - cast(-FACE), 2 * FACE);
    // Kolmice stěny ven; sklon z rozdílu krajních paprsků se odečítá, jinak by se chyba zdvojila.
    const heading = a + Math.PI - tilt;
    const at = (out: number) => ({ x: wall.x + Math.sin(heading) * out, z: wall.z + Math.cos(heading) * out });
    const desk = at(2);
    if (!usable(desk) || !usable(at(1))) continue;
    best = { wall: at(0.06), desk, heading }; shortest = d;
  }
  return best;
}

/** Místo nakládky za zádí vozu; směr vozu je (sin h, cos h). */
export function loadingPoint(vehicle: Point, heading: number): Point {
  return { x: vehicle.x - Math.sin(heading) * REAR, z: vehicle.z - Math.cos(heading) * REAR };
}
