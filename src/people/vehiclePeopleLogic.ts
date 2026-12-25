// Čistá logika obsazenosti a míst v kabině aut; bez DOM a vykreslování.
import { mulberry32 } from '../core/util';
import type { CarSpec } from '../vehicles/carSpecs';
import { PIVOTS } from './archetypes';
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
    seats.push({ role: 'passenger', x: driverX * 0.55, z: seatZ - 0.72 });
  }
  return seats;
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
