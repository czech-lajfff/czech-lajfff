// Čistá logika obsazenosti a míst v kabině aut; bez DOM a vykreslování.
import { mulberry32 } from '../core/util';
import type { CarSpec } from '../vehicles/carSpecs';
import { BODIES, PIVOTS } from './archetypes';
import type { PersonLook } from './generator';
import { seatHeight } from './rig';

export interface VehicleSeat { role: 'driver' | 'passenger'; x: number; z: number }

/** Stav auta pro čisté rozhodnutí, zda má dostat náhodnou posádku. */
export interface VehicleCrewStatus {
  /** Vozidlo právě řídí hráč: jeho vlastní Avatar se kreslí v kabině. */
  playerControlled: boolean;
  /** Auto stojí jako zaparkované, případně je provoz AI odstavil k obrubníku. */
  parked: boolean;
  /** Služební vůz jede nebo zasahuje; zůstává obsazený i při čekání na křižovatce. */
  responding?: boolean;
}

/** Zaparkovaná auta jsou prázdná; hráčovo auto používá jeho Avatar a IZS má posádku během zásahu. */
export function shouldHaveVehicleCrew(status: VehicleCrewStatus): boolean {
  return !status.playerControlled && (!status.parked || status.responding === true);
}

/** Jeden řidič v každém autě; služební kabiny mají obvykle druhou osobu, běžné vozy obsazují náhodně. */
export function vehicleSeats(spec: CarSpec, seed: number): VehicleSeat[] {
  const { driverX, seatZ } = spec.cockpit;
  const seats: VehicleSeat[] = [{ role: 'driver', x: driverX, z: seatZ }];
  const random = mulberry32(seed >>> 0);
  const service = ['ambulance', 'fire', 'police', 'responseVan', 'wasteTruck'].includes(spec.body);
  if (service || random() < 0.34) seats.push({ role: 'passenger', x: -driverX, z: seatZ });
  if ((spec.body === 'fire' || spec.body === 'responseVan') ? random() < 0.55 : !service && random() < 0.17) {
    seats.push(rearSeat(spec));
  }
  return seats;
}

const rearSeat = (spec: CarSpec): VehicleSeat => ({ role: 'passenger', x: spec.cockpit.driverX * 0.55, z: spec.cockpit.seatZ - 0.72 });

/**
 * Děti sedí vzadu: dítě z místa vedle řidiče přejde na volné zadní sedadlo, nebo si ho vymění s dospělým. Vpředu zůstane jen
 * tehdy, když vzadu už dítě sedí. `looks` a vrácená místa mají pořadí `seats`.
 */
export function childrenInBack(spec: CarSpec, seats: readonly VehicleSeat[], looks: readonly Pick<PersonLook, 'body'>[]): VehicleSeat[] {
  const out = [...seats], child = (i: number): boolean => BODIES[looks[i].body].kind === 'child';
  const front = out.findIndex((s, i) => i > 0 && s.z === spec.cockpit.seatZ), rear = out.findIndex((s) => s.z < spec.cockpit.seatZ);
  if (front < 0 || !child(front)) return out;
  if (rear < 0) out[front] = rearSeat(spec);
  else if (!child(rear)) [out[front], out[rear]] = [out[rear], out[front]];
  return out;
}

/** Opakovatelný seed z polohy, karoserie a ID (ID provozu zůstává stejné po celý život vozu). */
export function vehiclePeopleSeed(x: number, z: number, body: string, id = 0): number {
  let bodyHash = 2166136261;
  for (let i = 0; i < body.length; i++) bodyHash = Math.imul(bodyHash ^ body.charCodeAt(i), 16777619);
  return (Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663) ^ Math.imul(id, 83492791) ^ bodyHash) >>> 0;
}

/** Počátek sedící postavy nad sedadlem; shodné s výpočtem míst na lavičkách a v MHD. */
export function vehicleSeatY(spec: CarSpec, look: Pick<PersonLook, 'body' | 'scale'>): number {
  return Math.max(-0.02, spec.seatY - seatHeight(PIVOTS, look.body, look.scale));
}

/** nejvyšší bod sedící postavy (i s pokrývkou hlavy) nad sedem při měřítku 1, po střizích `ARCHETYPES`; hlídá `carCrew.test.ts` */
export const SITTING_CROWN: readonly number[] = [
  0.972, 0.972, 0.972, 0.978, 0.978, 0.951, 0.951, 0.951, 0.962, 0.962, 0.907, 0.907,
  0.907, 0.907, 0.912, 0.912, 0.922, 0.922, 0.922, 0.922, 0.929, 0.929, 0.755, 0.755,
  0.761, 0.709, 0.709, 0.709, 0.715, 0.935, 0.935, 0.935, 0.924, 0.924, 0.874, 0.874,
  0.874, 0.874, 0.88, 0.88, 0.945, 0.945, 1.112, 1.048, 1.094, 1.031, 1.066, 0.972,
  0.978, 1.085, 0.99, 0.995, 0.861, 1.075, 1.013, 1.028, 0.937, 0.943,
];

/**
 * Posazení jednoduché posádky v autě: počátek tak nízko, aby hlava zůstala pod střechou (vzadu se střecha svažuje víc),
 * a výška `floor` v soustavě postavy, pod kterou se chodidla a holeně přitisknou k prahu (`setCabinFloor`).
 */
export function carCrewFit(spec: CarSpec, look: Pick<PersonLook, 'arch' | 'body' | 'scale'>, seat: VehicleSeat): { y: number; floor: number } {
  const shape = spec.shape!, rear = seat.z < spec.cockpit.seatZ - 0.3;
  const top = seatHeight(PIVOTS, look.body, look.scale) + SITTING_CROWN[look.arch] * look.scale;
  const y = Math.min(vehicleSeatY(spec, look), shape.roof - (rear ? 0.14 : 0.05) - top);
  return { y, floor: (shape.sill + 0.02 - y) / look.scale };
}
