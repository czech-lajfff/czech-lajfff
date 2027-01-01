import { Vector3, type Matrix4, type Object3D } from 'three';
import { generatePerson, underRoof, type DressWeather } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import { STATE, seatHeight } from '../people/rig';
import { PIVOTS } from '../people/archetypes';
import { SEAT_BACKS, seatedY, seatLegs } from '../people/seatBack';
import { needsRedress, outOfView, wornFor } from '../people/wardrobe';
import { cabinCount, cabinSeat, rideFill, rideSlots, type CabinLoad, type RideSlot } from './cabinSeats';
import type { Car } from './Transit';
import type { StandGrip } from '../vehicles/ultra/standGrip';
import { funicularBay } from './models';
import { RIDE_SEAT, SEAT_GIVE, rideSpec } from './rideCabin';
import { rearRider, type RoadSeat } from './roadSeat';
import { besidePassenger, facingInspector } from './inspectorLogic';
import { seatOf } from './tramSections';

/** místo cestujícího ve voze, ve kterém sedí hráč (mimo Ultra): zapíše polohu do `out`, vrátí směr */
export type RideCabin = (index: number, seed: number, standing: boolean, out: Vector3) => number;
/** místa v podrobném voze Ultra */
export interface UltraCabin {
  seats: number; stands: number;
  /** světlo v kabině cestujících 0–1 */
  light: number;
  /** zapíše polohu sedadla nebo místa k stání do `out`, vrátí směr */
  place(slot: number, standing: boolean, out: Vector3, lift?: number): number;
  /** otočení sedadla kolem místní osy X podle sklonu příslušného článku */
  seatPitch(slot: number): number;
  /** kde stojí revizor před cestujícím (`stands` = obsazená místa k stání): zapíše místo na podlaze do `out`, vrátí směr pohledu na něj */
  beside(slot: number, standing: boolean, stands: readonly number[], out: Vector3): number;
  /** místo řidiče; false = vůz žádné nemá */
  driver(out: Vector3): number | false;
  /** čeho se drží stojící na místě `slot` otočený o `by`; `moving` = vůz jede, kdo tyč pustil, hledá jinou oporu */
  grip(slot: number, by: number, moving: boolean): StandGrip | null;
  /** přední článek: matice, výška podlahy a vzdálenost čela od středu */
  front?: { matrix: Matrix4; floor: number; half: number };
}
/** den a čas pro zaplnění vozů */
export interface RideDay { hour: number; weekend: boolean }

/** v Ultra jsou lidé vidět i ve vozech opodál, celkem ale nejvýš tolik */
export const ULTRA_RIDERS = { max: 150, car: 72, reach: 85 };
/** řidič v kabině: sedák a pult vůči podlaze a středu sedadla (m) */
const DRIVER_SEAT = { driver: true, shift: [0, 0, 0], seat: 0.5, floor: 0, wheel: [0, 0.78, 0.5], legroom: 0.6, window: 1 } as const;
/** horní plocha sedáku nad podlahou vozu Ultra (m) */
const SEAT_TOP = SEAT_BACKS.coach.top;

/** cestující, kterého může zkontrolovat revizor; `key` platí po celou dobu jeho jízdy */
export interface Passenger {
  key: object; id: number; standing: boolean;
  /** místo revizora na podlaze před cestujícím a směr pohledu na něj */
  beside(out: Vector3): number;
}

/** skříně článků vozů s měchem (obecná tramvaj, KT8, kloubový autobus a trolejbus), jinak nic */
function jointed(car: Car) {
  if (car.kind === 'tram') return car.tram && car.tram !== 'short' ? rideSpec(car.tram).sections : [];
  return (car.kind === 'bus' || car.kind === 'trolleybus') && car.partLen > 17 ? rideSpec('busLong').sections : [];
}

type Rider = ReturnType<typeof cabinSeat> & { id: number; /** zvednutí na sedák (m) */ lift: number };
interface UltraRiders { frame: number; seed: number; worn: number; slots: RideSlot[]; riders: { id: number; look: number; adult: boolean; lift: number }[]; driver: number; count: number; hour: number }

/** Všechny vozy sdílejí dávku chodců; po skrytí vozu jeho instance hned uvolníme. */
export class CabinPeople {
  private cabins = new Map<Object3D, { frame: number; riders: Rider[]; seed: number; worn: number }>();
  /** vozy Ultra mají vlastní seznam: víc lidí a jiná místa */
  private ultra = new Map<Object3D, UltraRiders>();
  private frame = 0;
  private readonly near: { car: Car; node: Object3D; k: number; d2: number }[] = [];
  private readonly local = new Vector3();
  /** cestující, u kterého stojí revizor: do konce kontroly nevystoupí */
  held: object | null = null;
  constructor(private people: PeopleRenderer) {}

  /** směr cestujícího v `local`; kontrolovaný se dívá na revizora (= kameru) */
  private facing(rider: object, facing: number, standing: boolean, camera: Vector3): number {
    return rider === this.held ? facingInspector(facing, camera.x - this.local.x, camera.z - this.local.z, standing) : facing;
  }

  /** cestující vozu, ve kterém sedí hráč (bez řidiče); mimo Ultra jen v prvním voze, další vnitřek nemají */
  passengers(car: Car): Passenger[] {
    const out: Passenger[] = [], low = this.cabins.get(car.mesh), place = car.mesh.userData.rideCabin as RideCabin | undefined;
    let around: { x: number; z: number; o: Rider }[] | undefined;
    if (low && place) low.riders.forEach((r, i) => out.push({ key: r, id: r.id, standing: r.standing, beside: (at) => {
      const node = car.mesh, seat = seatOf(node), h = node.rotation.y;
      node.updateMatrixWorld();
      // místo revizora se během kontroly nemění, i když někdo vystoupí
      const local = () => (seat ? seat.local(at.x, at.z) : node.worldToLocal(at));
      around ??= low.riders.flatMap((o, j) => {
        if (!o.standing) return [];
        place(j, low.seed % 97, true, at);
        const { x, z } = local();
        return [{ x, z, o }];
      });
      const facing = place(i, low.seed % 97, r.standing, at), p = local();
      const spot = besidePassenger(p.x, p.z, seat ? 0 : facing - h, car.partLen / 2, r.standing, around.filter((q) => q.o !== r));
      if (seat) return seat.place(spot.x, spot.z, at) + spot.turn;
      node.localToWorld(at.set(spot.x, at.y, spot.z));
      return h + spot.turn;
    } }));
    for (const node of [car.mesh, ...(car.extra ?? [])]) {
      const c = this.ultra.get(node), cabin = node.userData.ultraCabin as UltraCabin | undefined;
      if (!c || !cabin) continue;
      const stands = c.slots.slice(0, c.riders.length).flatMap((s) => (s.standing ? [s.slot] : []));
      c.riders.forEach((r, i) => out.push({ key: r, id: r.id, standing: c.slots[i].standing,
        beside: (at) => cabin.beside(c.slots[i].slot, c.slots[i].standing, stands, at) }));
    }
    return out;
  }

  update(cars: readonly Car[], camera: Vector3, hour: number, outside: DressWeather | null, load: CabinLoad, festiveCrowd: boolean, weekend = false) {
    this.frame++;
    const dress = outside && underRoof(outside);
    this.updateUltra(cars, camera, { hour, weekend }, dress, load, festiveCrowd);
    let remaining = festiveCrowd ? 0 : 20;
    for (const car of cars) {
      if (!dress || !remaining || (car.kind !== 'bus' && car.kind !== 'tram' && car.kind !== 'trolleybus' && car.kind !== 'funicular')) continue;
      for (let k = 0; k <= (car.extra?.length ?? 0); k++) {
        const node = k ? car.extra![k - 1] : car.mesh;
        if (!remaining || node.userData.ultraCabin || !node.userData.detailedBody || !node.visible || node.position.distanceToSquared(camera) > 40 * 40) continue;
        let cabin = this.cabins.get(node);
        if (!cabin) {
          const seed = Math.imul(node.id, 2654435761) >>> 0;
          cabin = { frame: this.frame, riders: [], seed, worn: wornFor(dress) };
          this.cabins.set(node, cabin);
        }
        cabin.frame = this.frame;
        const delta = k === 0 ? load.delta(car, car.next) : 0;
        const base = cabinCount(car.partLen, hour, cabin.seed) + delta;
        const count = Math.min(remaining, Math.max(0, car.kind === 'funicular' ? car.passengers ?? base : base));
        remaining -= count;
        const { riders, seed } = cabin;
        if (needsRedress(cabin.worn, dress) && (dress.jumped || outOfView(this.people.view, 20)(node.position.x, node.position.y, node.position.z))) {
          cabin.worn = wornFor(dress);
          riders.forEach((r, i) => this.people.setLook(r.id, generatePerson((seed + i * 8191) >>> 0, dress)));
        }
        while (riders.length > count && riders[riders.length - 1] !== this.held) this.people.remove(riders.pop()!.id);
        while (riders.length < count) {
          const i = riders.length, seat = cabinSeat(car.partLen, i, seed, jointed(car));
          const look = generatePerson((seed + i * 8191) >>> 0, dress);
          const standing = car.kind === 'funicular' || seat.standing, lift = standing ? 0 : seatedY(RIDE_SEAT.top - SEAT_GIVE, seatHeight(PIVOTS, look.body, look.scale));
          const id = this.people.add(look, 0, 0, 0, 0, standing ? STATE.STAND : STATE.SIT);
          if (!standing) this.people.setSeatLegs(id, seatLegs(look.body, look.scale, lift));
          riders.push({ ...seat, lift, id });
        }
        const h = node.rotation.y, c = Math.cos(h), s = Math.sin(h);
        if (car.kind === 'funicular') {
          for (let i = 0; i < riders.length; i++) {
            const compartment = Math.floor(i / 6) % 4, slot = i % 6;
            const x = slot % 2 ? -0.62 : 0.62;
            const row = Math.floor(slot / 2);
            const { z, floor } = funicularBay(compartment);
            const world = node.localToWorld(this.local.set(x, floor, z + (row - 1) * 0.64));
            const r = riders[i];
            this.people.setTransform(r.id, world.x, world.y, world.z, h + (slot % 2 ? Math.PI / 2 : -Math.PI / 2));
          }
        } else if (node.userData.rideCabin) {
          const place = node.userData.rideCabin as RideCabin;
          riders.forEach((r, i) => {
            const facing = place(i, seed % 97, r.standing, this.local);
            // místo, ze kterého se dívá hráč, zůstává volné
            const mine = Math.hypot(this.local.x - camera.x, this.local.z - camera.z) < 0.75;
            this.people.setTransform(r.id, this.local.x, this.local.y + (mine ? -60 : r.lift), this.local.z,
              this.facing(r, facing + (r.standing ? 0.8 : 0), r.standing, camera));
          });
        } else {
          const y = node.position.y + (car.tram === 'short' ? 0.84 : 0.42);
          const seat = seatOf(node), at = this.local, road = node.userData.roadSeat as RoadSeat | undefined;
          for (const r of riders) {
            at.set(node.position.x + c*r.x + s*r.z, y, node.position.z - s*r.x + c*r.z);
            const rear = rearRider(road, r.x, 0.42, r.z, at);
            const facing = rear ?? seat?.place(r.x, r.z, at) ?? h;
            this.people.setTransform(r.id, at.x, rear === null ? y : at.y, at.z, facing + (r.standing ? 0.8 : 0));
          }
        }
      }
    }
    for (const [node, cabin] of this.cabins) if (cabin.frame !== this.frame) {
      for (const r of cabin.riders) this.people.remove(r.id);
      this.cabins.delete(node);
    }
  }

  /** je kamera uvnitř vozu, tedy u některého sedadla nebo místa k stání? */
  private inside(place: UltraCabin, camera: Vector3): boolean {
    for (const [n, standing] of [[place.seats, false], [place.stands, true]] as const) for (let i = 0; i < n; i++) {
      place.place(i, standing, this.local);
      const up = camera.y - this.local.y;
      if (up > 0 && up < 2.4 && Math.hypot(this.local.x - camera.x, this.local.z - camera.z) < 0.8) return true;
    }
    return false;
  }

  private updateUltra(cars: readonly Car[], camera: Vector3, day: RideDay, dress: DressWeather | null, load: CabinLoad, festiveCrowd: boolean): void {
    const near = this.near;
    near.length = 0;
    if (dress) for (const car of cars) for (let k = 0; k <= (car.extra?.length ?? 0); k++) {
      const node = k ? car.extra![k - 1] : car.mesh;
      if (!node.userData.ultraCabin || !node.visible) continue;
      const d2 = node.position.distanceToSquared(camera);
      if (d2 < ULTRA_RIDERS.reach ** 2) near.push({ car, node, k, d2 });
    }
    near.sort((a, b) => a.d2 - b.d2);
    let remaining = festiveCrowd ? 40 : ULTRA_RIDERS.max;
    // na konci dlouhého vozu mohou mít kratší články opodál střed blíž než ten, ve kterém sedí hráč;
    // revizor stojí v uličce, kam sedadla nedosáhnou: jeho vůz určí kontrolovaný
    const mineCar = near.find(({ node, d2 }) => d2 < 20 * 20 && (this.ultra.get(node)?.riders.some((r) => r === this.held)
      || this.inside(node.userData.ultraCabin as UltraCabin, camera)))?.car;
    for (const { car, node, k } of near) {
      const place = node.userData.ultraCabin as UltraCabin, inView = !outOfView(this.people.view, 20)(node.position.x, node.position.y, node.position.z);
      let c = this.ultra.get(node);
      const fresh = !c;
      if (!c) {
        const seed = Math.imul(node.id, 2654435761) >>> 0;
        c = { frame: 0, seed, worn: wornFor(dress!), slots: rideSlots(place.seats, place.stands, seed), riders: [], driver: -1, count: 0, hour: day.hour };
        this.ultra.set(node, c);
      }
      c.frame = this.frame;
      // počet se mění v zastávce, mimo záběr nebo po skoku času, za jízdy nikdo nezmizí
      if (fresh || !inView || car.dwell > 0 || Math.abs(day.hour - c.hour) > 0.5) {
        const { route, variant, track } = car.line;
        const fill = rideFill({ ...day, headway: variant.headwaySec, night: !!route.night, along: car.s / Math.max(1, track.length), seed: c.seed });
        c.count = Math.max(0, Math.round(fill * place.seats) + (k ? 0 : load.delta(car, car.next)));
        c.hour = day.hour;
      }
      const count = Math.min(c.count, c.slots.length, ULTRA_RIDERS.car, remaining), { riders, slots, seed } = c;
      remaining -= count;
      if (needsRedress(c.worn, dress!) && (dress!.jumped || !inView)) {
        c.worn = wornFor(dress!);
        for (const r of riders) this.people.setLook(r.id, generatePerson(r.look, dress!, r.adult ? 'adult' : undefined));
        if (c.driver >= 0) this.people.setLook(c.driver, generatePerson(seed, dress!, 'adult'));
      }
      while (riders.length > count && riders[riders.length - 1] !== this.held) this.people.remove(riders.pop()!.id);
      while (riders.length < count) {
        // pozdě večer a v noci děti nejezdí
        const i = riders.length, late = day.hour >= 22 || day.hour < 5, look = (seed + i * 8191) >>> 0, adult = late && look % 9 > 0;
        const person = generatePerson(look, dress!, adult ? 'adult' : undefined);
        // dítě má kratší bérce než sedadlo: zvedne se na sedák, nohy mu visí
        const lift = slots[i].standing ? 0 : seatedY(SEAT_TOP, seatHeight(PIVOTS, person.body, person.scale));
        riders.push({ look, adult, lift, id: this.people.add(person, 0, -99, 0, 0, slots[i].standing ? STATE.STAND : STATE.SIT) });
      }
      riders.forEach((r, i) => {
        const { standing, slot } = slots[i], facing = place.place(slot, standing, this.local, r.lift);
        // místo, ze kterého se dívá hráč, zůstává volné
        const mine = Math.hypot(this.local.x - camera.x, this.local.z - camera.z) < (standing ? 0.55 : 0.75);
        const turned = this.facing(r, facing, standing, camera);
        this.people.setCabin(r.id, place.light, car === mineCar, standing ? 0 : place.seatPitch(slot));
        this.people.setTransform(r.id, this.local.x, this.local.y - (mine ? 60 : 0), this.local.z, turned);
        // kontrolovaný se otočil k revizorovi, tyč ale zůstala na místě
        if (standing) this.people.setGrip(r.id, place.grip(slot, turned - facing, car.dwell <= 0));
      });
      const facing = k ? false : place.driver(this.local);
      if (facing === false) continue;
      if (c.driver < 0) {
        c.driver = this.people.add(generatePerson(seed, dress!, 'adult'), 0, -99, 0, 0, STATE.DRIVE);
        this.people.setCrewSeat(c.driver, DRIVER_SEAT);
      }
      this.people.setTransform(c.driver, this.local.x, this.local.y, this.local.z, facing);
      // kabina řidiče je v noci zhasnutá, světlo do ní jde jen zezadu
      this.people.setCabin(c.driver, place.light * 0.3, car === mineCar);
    }
    for (const [node, c] of this.ultra) if (c.frame !== this.frame) {
      for (const r of c.riders) this.people.remove(r.id);
      if (c.driver >= 0) this.people.remove(c.driver);
      this.ultra.delete(node);
    }
  }
}
