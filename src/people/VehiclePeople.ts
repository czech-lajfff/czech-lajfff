// Řidiči a spolujezdci blízkých aut přes sdílený PeopleRenderer; vzdálená auta nemají vlastní postavy.
import { poseLift, type WheelPose } from '../vehicles/wheelGround';
import { EMERGENCY_SPECS, type CarSpec } from '../vehicles/carSpecs';
import { PARK } from '../roads/trafficLogic';
import { loadLate } from '../core/loadLate';
import { crewUniform } from './crewUniform';
import { deepWinter, generateDriver, generatePerson, generateWorker, underRoof, type DressWeather, type PersonLook } from './generator';
import type { PeopleRenderer } from './PeopleRenderer';
import { STATE } from './rig';
import { needsRedress, wornFor } from './wardrobe';
import { ultraPeople } from './ultra/ultraFlag';
import { carCrewFit, childrenInBack, shouldHaveVehicleCrew, vehiclePeopleSeed, vehicleSeatY, vehicleSeats, type VehicleSeat } from './vehiclePeopleLogic';

type SeatPose = Pick<WheelPose, 'dy' | 'pitch' | 'roll'>;
export interface VehicleOccupantSource {
  readonly carSpec: CarSpec | null;
  readonly pos: { x: number; y: number; z: number };
  readonly heading: number;
  readonly home?: { x: number; z: number };
  readonly id?: number;
  readonly maintenance?: unknown;
  readonly externalModel?: boolean;
  readonly parked: boolean;
  /** posazení vozu koly na nakreslenou vozovku */
  readonly tilt?: SeatPose;
}
export interface TrafficOccupantSource {
  readonly id: number;
  readonly spec: CarSpec;
  readonly x: number; readonly y: number; readonly z: number; readonly h: number;
  readonly park: number;
  readonly tilt?: SeatPose | null;
  readonly izs: keyof typeof EMERGENCY_SPECS | null;
}

const MAX_DISTANCE = 64;
const MAX_CARS = 20;
const MAX_SOURCES = 160;
const NO_SOURCE: object = {};
/** ve služebním voze pracuje celá posádka */
const SERVICE: ReadonlySet<CarSpec['body']> = new Set<CarSpec['body']>(['police', 'ambulance', 'fire', 'responseVan', 'wasteTruck']);
/** z povolání se řídí služební vozy, taxi a dodávky; ostatní auta jsou soukromá */
export const professionalDriver = (body: CarSpec['body']): boolean => SERVICE.has(body) || body === 'taxi' || body === 'van';
interface Candidate { source: object; spec: CarSpec; x: number; y: number; z: number; h: number; seed: number; d2: number; tilt?: SeatPose | null }
interface Occupant { id: number; seat: VehicleSeat; y: number }
interface CarOccupants { people: Occupant[]; /** číslo posledního snímku, ve kterém auto patřilo k nejbližším */ frame: number }

export class VehiclePeople {
  private worn = NaN;
  private readonly records = new Map<object, CarOccupants>();
  private frame = 0;
  private readonly pool: Candidate[] = Array.from({ length: MAX_SOURCES }, () => ({ source: {}, spec: null as unknown as CarSpec, x: 0, y: 0, z: 0, h: 0, seed: 0, d2: 0 }));
  private readonly selected: Candidate[] = [];
  private poolCount = 0;
  private selectedCount = 0;
  /** místa a oděv podrobných posádek; mimo Ultra null a nestahuje se */
  private ultra: typeof import('./ultra/ultraCrew') | null = null;
  private ultraRetry = 0;

  constructor(private readonly renderer: PeopleRenderer) {}

  /** Počet aut s vykreslenou posádkou (užitečné i pro diagnostiku a prohlížečové testy). */
  get count(): number { return this.records.size; }
  get peopleCount(): number { let n = 0; for (const r of this.records.values()) n += r.people.length; return n; }

  /** Odebere všechny posádky a uvolní odkazy na auta. */
  private clearCrews(): void {
    for (const record of this.records.values()) {
      for (const p of record.people) this.renderer.remove(p.id);
    }
    this.records.clear();
    this.poolCount = this.selectedCount = 0;
    for (const candidate of this.pool) candidate.source = NO_SOURCE;
  }

  /** po zapnutí a vypnutí Ultra posádky vzniknou znovu */
  private syncUltra(): void {
    if (ultraPeople() === (this.ultra !== null)) return;
    if (this.ultra) { this.ultra = null; this.clearCrews(); return; }
    if (performance.now() < this.ultraRetry) return;
    this.ultraRetry = performance.now() + 10_000;
    void loadLate(() => import('./ultra/ultraCrew')).then((m) => { if (ultraPeople() && !this.ultra) { this.clearCrews(); this.ultra = m; } })
      .catch((error: unknown) => console.warn('Posádky Ultra se nenačetly', error));
  }

  update(vehicles: readonly VehicleOccupantSource[], traffic: readonly TrafficOccupantSource[], camera: { x: number; y: number; z: number },
    dress: DressWeather | null, current: object | null): void {
    if (!dress) { this.clearCrews(); return; }
    // po skoku v čase se posádky převléknou, jinak až s dalším autem
    if (dress.jumped && needsRedress(this.worn, dress)) this.clearCrews();
    this.syncUltra();
    this.poolCount = this.selectedCount = 0;
    this.frame++;

    // běží každý snímek: bez uzávěrů, iterátorů a záznamů, které by se musely uklízet
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const spec = v.carSpec;
      if (!spec || v.externalModel || v.maintenance ||
        !shouldHaveVehicleCrew({ playerControlled: v === current, parked: v.parked })) continue;
      const { x, y, z } = v.pos, d2 = (x - camera.x) ** 2 + (y - camera.y) ** 2 + (z - camera.z) ** 2;
      const base = v.home ?? v.pos;
      this.offer(v, spec, x, y, z, v.heading, vehiclePeopleSeed(base.x, base.z, spec.body, v.id ?? 0), d2, v.tilt);
    }
    for (let i = 0; i < traffic.length; i++) {
      const c = traffic[i];
      const responding = c.izs !== null;
      const parked = c.park === PARK.stopped || c.park === PARK.waiting;
      if (!shouldHaveVehicleCrew({ playerControlled: false, parked, responding })) continue;
      const spec = c.izs ? EMERGENCY_SPECS[c.izs] : c.spec;
      const d2 = (c.x - camera.x) ** 2 + (c.y - camera.y) ** 2 + (c.z - camera.z) ** 2;
      // jen podle ID: táž posádka, i když auto na chvíli vypadne z nejbližších
      this.offer(c, spec, c.x, c.y, c.z, c.h, vehiclePeopleSeed(0, 0, spec.body, c.id), d2, c.tilt);
    }

    for (let i = 0; i < this.selectedCount; i++) {
      const c = this.selected[i];
      let record = this.records.get(c.source);
      if (!record) {
        this.worn = wornFor(dress);
        const seats = vehicleSeats(c.spec, c.seed);
        const looks = seats.map((seat, index) => {
          const ultra = this.ultra, seed = (c.seed + Math.imul(index + 1, 0x9e3779b9)) >>> 0, service = SERVICE.has(c.spec.body);
          // v kabině se jede bez zimní bundy a čepice
          const wear: DressWeather = ultra && service ? { temp: 14 } : ultra && (dress.temp < 9 || deepWinter(dress)) ? { temp: 12 } : ultra ? underRoof(dress) : dress;
          const driver = seat.role === 'driver';
          return (service || driver && professionalDriver(c.spec.body) ? generateWorker : driver ? generateDriver : generatePerson)(seed, wear);
        });
        const places = childrenInBack(c.spec, seats, looks);
        const people = looks.map((look, index) => {
          const ultra = this.ultra, seat = places[index];
          const gear = crewUniform(c.spec.body, look.palette);
          const id = this.renderer.add(look, 0, 0, 0, c.h, seat.role === 'driver' ? STATE.DRIVE : STATE.SIT);
          this.renderer.slots.riders.add(id);
          let y = vehicleSeatY(c.spec, look);
          if (ultra) this.renderer.setCrewSeat(id, ultra.crewSeat(c.spec, seat, y, gear));
          else {
            const fit = carCrewFit(c.spec, look, seat);
            y = fit.y;
            this.renderer.setCabinFloor(id, fit.floor);
          }
          return { seat, id, y };
        });
        record = { people, frame: this.frame };
        this.records.set(c.source, record);
      }
      record.frame = this.frame;
      const co = Math.cos(c.h), si = Math.sin(c.h);
      for (let j = 0; j < record.people.length; j++) {
        const p = record.people[j];
        const lx = p.seat.x, lz = p.seat.z;
        this.renderer.setTransform(p.id, c.x + co * lx + si * lz, c.y + poseLift(c.tilt, lx, lz) + p.y,
          c.z - si * lx + co * lz, c.h);
      }
    }
    this.records.forEach(this.dropGone);
    // Odešlá auta ani jejich objekty nesmějí zůstat v pomocném fondu do dalšího snímku.
    for (let i = 0; i < this.poolCount; i++) this.pool[i].source = NO_SOURCE;
  }

  /** zapíše auto do fondu a udrží `selected` seřazené podle vzdálenosti */
  private offer(source: object, spec: CarSpec, x: number, y: number, z: number, heading: number, seed: number, d2: number, tilt?: SeatPose | null): void {
    if (d2 > MAX_DISTANCE * MAX_DISTANCE || this.poolCount >= this.pool.length) return;
    const c = this.pool[this.poolCount++];
    c.source = source; c.spec = spec; c.x = x; c.y = y; c.z = z; c.h = heading; c.seed = seed; c.d2 = d2; c.tilt = tilt;
    let at = this.selectedCount;
    if (at === MAX_CARS && d2 >= this.selected[at - 1].d2) return;
    if (at < MAX_CARS) this.selectedCount++;
    else at--;
    while (at > 0 && this.selected[at - 1].d2 > d2) {
      if (at < MAX_CARS) this.selected[at] = this.selected[at - 1];
      at--;
    }
    this.selected[at] = c;
  }

  private readonly dropGone = (record: CarOccupants, source: object): void => {
    if (record.frame === this.frame) return;
    for (const p of record.people) this.renderer.remove(p.id);
    this.records.delete(source);
  };
}
