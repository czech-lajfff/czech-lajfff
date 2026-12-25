import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { TAXI_STANDS, type TaxiStandData } from '../data/taxiStands';
import { toLocal } from '../geo/proj';
import { taxiDemandFactor, taxiQueueHeadway } from './taxiMeter';
import { ColorGeo } from '../vehicles/colorGeo';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import type { MergeMesh, MergeSource } from '../city/StreetFurniture';
import { footSegs } from '../city/StreetFurniture';
import type { RoadGraph } from '../roads/RoadGraph';
import { deriveTaxiStandLayout, TAXI_QUEUE_GAP, taxiDeparturePath, taxiStandQueueCapacity, type TaxiStandLayout, type TaxiStandSlot } from './taxiStandLayout';

const MAX_DRAW_M = 140;
const VEHICLE_WIDTH = 1.82;
const VEHICLE_LENGTH = 4.7;
const REFILL_DIST = 300;

export interface TaxiStandRuntime {
  readonly data: TaxiStandData;
  x: number;
  z: number;
  readonly queueCars: Vehicle[];
  playerTaxi: Vehicle | null;
  layout: TaxiStandLayout | null;
  slots: TaxiStandSlot[];
  refillTimer: number;
}

interface CarMotion {
  vehicle: Vehicle;
  elapsed: number;
  duration: number;
  from: { x: number; z: number; heading: number };
  to: { x: number; z: number; heading: number };
  departure?: { points: { x: number; z: number; heading: number }[]; cumulative: number[]; length: number };
}

function taxiSignGeometry(): MergeMesh {
  const g = new ColorGeo();
  g.box(0.06, 2.25, 0.06, 0, 1.125, 0, '#858b8e')
    .box(0.92, 0.54, 0.12, 0, 2.16, 0, '#f2f1e9')
    .box(0.84, 0.46, 0.025, 0, 2.16, 0.073, '#174d84')
    .box(0.84, 0.46, 0.025, 0, 2.16, -0.073, '#174d84');
  const white = '#fff';
  // Blokové písmo TAXI je součástí společné geometrie mobiliáře, nikoli samostatná texturovaná dávka.
  g.box(0.16, 0.035, 0.012, -0.29, 2.27, 0.092, white).box(0.035, 0.19, 0.012, -0.29, 2.16, 0.092, white);
  g.box(0.035, 0.20, 0.012, -0.10, 2.16, 0.092, white, 0, 0, -0.28)
    .box(0.035, 0.20, 0.012, -0.10, 2.16, 0.092, white, 0, 0, 0.28)
    .box(0.12, 0.03, 0.012, -0.10, 2.13, 0.092, white);
  g.box(0.035, 0.20, 0.012, 0.09, 2.16, 0.092, white, 0, 0, -0.62)
    .box(0.035, 0.20, 0.012, 0.09, 2.16, 0.092, white, 0, 0, 0.62);
  g.box(0.035, 0.20, 0.012, 0.29, 2.16, 0.092, white)
    .box(0.08, 0.03, 0.012, 0.29, 2.26, 0.092, white)
    .box(0.08, 0.03, 0.012, 0.29, 2.06, 0.092, white);
  // Druhá strana je zrcadlená, aby TAXI zůstalo čitelné i z protisměru.
  const back = (w: number, h: number, x: number, y: number, rz = 0) => g.box(w, h, 0.012, -x, y, -0.092, white, 0, 0, -rz);
  back(0.16, 0.035, -0.29, 2.27); back(0.035, 0.19, -0.29, 2.16);
  back(0.035, 0.20, -0.10, 2.16, -0.28); back(0.035, 0.20, -0.10, 2.16, 0.28); back(0.12, 0.03, -0.10, 2.13);
  back(0.035, 0.20, 0.09, 2.16, -0.62); back(0.035, 0.20, 0.09, 2.16, 0.62);
  back(0.035, 0.20, 0.29, 2.16); back(0.08, 0.03, 0.29, 2.26); back(0.08, 0.03, 0.29, 2.06);
  const indexed = g.build();
  const flat = indexed.toNonIndexed();
  const pos = (flat.getAttribute('position').array as Float32Array).slice();
  const nrm = (flat.getAttribute('normal').array as Float32Array).slice();
  const col = (flat.getAttribute('color').array as Float32Array).slice();
  const verts = pos.length / 3;
  indexed.dispose(); flat.dispose();
  return { pos, nrm, col, verts };
}

/** Pět skutečných stanovišť taxi: značky jdou do společného draw callu mobiliáře, nikoli do vlastní dávky. */
export class TaxiStands implements MergeSource {
  readonly entries: TaxiStandRuntime[] = [];
  dirty = true;
  readonly stats = { drawn: 0, tris: 0, queueCars: 0, departing: 0 };
  private readonly sign = taxiSignGeometry();
  private readonly motions = new Map<Vehicle, CarMotion>();
  private readonly postMeshes = new Map<string, { x: number; z: number; h: number; y: number }>();
  private graph: RoadGraph | null = null;

  constructor(private readonly ctx: GameCtx, private readonly vm: VehicleManager,
    private readonly getGraph: () => RoadGraph | null,
    private readonly getTransitStops: () => readonly { x: number; z: number }[]) {
    for (const data of TAXI_STANDS) {
      const [x, z] = toLocal(data.lat, data.lon);
      this.entries.push({ data, x, z, queueCars: [], playerTaxi: null, layout: null, slots: [], refillTimer: 0 });
    }
  }

  private ensureLayouts(): void {
    if (this.graph) return;
    const graph = this.getGraph();
    if (!graph) return;
    this.graph = graph;
    for (const stand of this.entries) {
      const layout = deriveTaxiStandLayout(stand.data, graph, this.getTransitStops(), (x, z, heading) => this.blocked(x, z, heading));
      stand.layout = layout;
      if (!layout?.slots.length) continue;
      stand.slots = layout.slots;
      stand.x = layout.slots[0].x; stand.z = layout.slots[0].z;
      const count = Math.min(stand.data.queueAhead, taxiStandQueueCapacity(layout));
      for (let i = 0; i < count; i++) stand.queueCars.push(this.makeQueueCar(stand, i));
      const playerSlot = layout.slots[count];
      if (playerSlot) {
        stand.playerTaxi = new Vehicle('taxi', playerSlot.x, playerSlot.z, playerSlot.heading, '#f2c418', true);
        this.vm.addVehicle(stand.playerTaxi);
      }
      this.addSign(stand);
      this.dirty = true;
    }
  }

  private blocked(x: number, z: number, heading: number): boolean {
    const c = this.ctx.collision, ground = c.groundAt(x, z), aheadX = Math.sin(heading), aheadZ = Math.cos(heading);
    const rightX = Math.cos(heading), rightZ = -Math.sin(heading);
    const front = VEHICLE_LENGTH / 2 - 0.15, half = VEHICLE_WIDTH / 2 - 0.1;
    for (const along of [-front, 0, front]) for (const across of [-half, half]) {
      const px = x + aheadX * along + rightX * across;
      const pz = z + aheadZ * along + rightZ * across;
      if (c.inside(px, pz, ground.y + 1)) return true;
    }
    return false;
  }

  private makeQueueCar(stand: TaxiStandRuntime, index: number): Vehicle {
    const p = stand.slots[index];
    const car = new Vehicle('taxi', p.x, p.z, p.heading, '#f2c418', true);
    car.queueOnly = true;
    this.vm.addVehicle(car);
    return car;
  }

  private addSign(stand: TaxiStandRuntime): void {
    if (this.postMeshes.has(stand.data.id) || !stand.layout?.slots[0]) return;
    const slot = stand.layout.slots[0], rx = Math.cos(slot.heading), rz = -Math.sin(slot.heading);
    let x = 0, z = 0, y = 0, found = false;
    for (const offset of [2.0, 1.35, 2.6]) {
      x = slot.x + rx * offset; z = slot.z + rz * offset;
      y = this.ctx.collision.groundAt(x, z).y;
      if (!this.ctx.collision.inside(x, z, y + 1.2)) { found = true; break; }
    }
    if (!found) return;
    this.ctx.collision.addSegs(`taxi-sign:${stand.data.id}`, footSegs(x, z, slot.heading, 0.055, 0.055, y - 0.3, y + 2.8));
    this.postMeshes.set(stand.data.id, { x, z, h: slot.heading, y });
  }

  private ensureGraphFor(): void { this.ensureLayouts(); }

  nearest(x: number, z: number, maxDistance: number): TaxiStandRuntime | null {
    this.ensureGraphFor();
    let best: TaxiStandRuntime | null = null, nearest = maxDistance;
    for (const stand of this.entries) {
      if (!stand.layout) continue;
      const d = Math.hypot(x - stand.x, z - stand.z);
      if (d < nearest) { nearest = d; best = stand; }
    }
    return best;
  }

  get(id: string): TaxiStandRuntime | undefined { this.ensureGraphFor(); return this.entries.find(stand => stand.data.id === id); }

  slot(stand: TaxiStandRuntime, index: number): TaxiStandSlot | null {
    this.ensureGraphFor();
    if (!stand.slots.length) return null;
    return stand.slots[Math.min(stand.slots.length - 1, Math.max(0, index))] ?? null;
  }

  /** Oznámí místo na konci fronty, ale vozidlo do něj nikdy nepřenese. */
  join(stand: TaxiStandRuntime, vehicle: Vehicle): { position: number; slot: TaxiStandSlot; ready: boolean } | null {
    const position = stand.queueCars.length, target = this.slot(stand, position);
    if (!target) return null;
    const parked = stand.playerTaxi;
    if (parked && parked !== vehicle && parked !== this.vm.current && !parked.occupied && !this.motions.has(parked)) {
      if (Math.hypot(vehicle.pos.x - target.x, vehicle.pos.z - target.z) < 8 && stand.layout) {
        const parkedSlot = this.slot(stand, position);
        if (this.startDeparture(stand, parked, parkedSlot?.s ?? stand.layout.anchorS)) stand.playerTaxi = null;
      }
    }
    const occupied = (parked && parked !== vehicle && Math.hypot(parked.pos.x - target.x, parked.pos.z - target.z) < 2.8)
      || [...this.motions.values()].some((motion) => motion.departure && Math.hypot(motion.vehicle.pos.x - target.x, motion.vehicle.pos.z - target.z) < 2.8);
    return { position, slot: target, ready: !occupied };
  }

  /** Vůz v čele odjíždí po silničním grafu, zbytek řady plynule popojede o jedno místo. */
  advance(stand: TaxiStandRuntime): TaxiStandSlot | null {
    const departed = stand.queueCars.shift();
    if (departed && stand.layout) this.startDeparture(stand, departed, stand.layout.anchorS);
    for (let i = 0; i < stand.queueCars.length; i++) this.move(stand.queueCars[i], this.slot(stand, i), TAXI_QUEUE_GAP / 1.45);
    if (stand.playerTaxi && stand.playerTaxi !== this.vm.current && !stand.playerTaxi.occupied) {
      const playerSlot = this.slot(stand, stand.queueCars.length);
      if (playerSlot) this.move(stand.playerTaxi, playerSlot, TAXI_QUEUE_GAP / 1.45);
    }
    const slot = this.slot(stand, stand.queueCars.length);
    stand.refillTimer = taxiQueueHeadway(stand.data.ridesPerHour, stand.data.demand, this.ctx.time.hour, this.ctx.gameMode);
    return slot;
  }

  private move(vehicle: Vehicle, to: TaxiStandSlot | null, duration: number): void {
    if (!to) return;
    vehicle.engineOn = true;
    this.motions.set(vehicle, { vehicle, elapsed: 0, duration,
      from: { x: vehicle.pos.x, z: vehicle.pos.z, heading: vehicle.heading },
      to: { x: to.x, z: to.z, heading: to.heading },
    });
  }

  private startDeparture(stand: TaxiStandRuntime, vehicle: Vehicle, startS: number): boolean {
    if (!this.graph || !stand.layout) return false;
    const points = taxiDeparturePath(stand.layout, this.graph, 520, startS);
    if (points.length < 2) return false;
    vehicle.queueOnly = true;
    const cumulative = [0];
    for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    vehicle.engineOn = true;
    this.motions.set(vehicle, { vehicle, elapsed: 0, duration: cumulative.at(-1)! / 8,
      from: { x: vehicle.pos.x, z: vehicle.pos.z, heading: vehicle.heading },
      to: { x: points.at(-1)!.x, z: points.at(-1)!.z, heading: points.at(-1)!.heading },
      departure: { points, cumulative, length: cumulative.at(-1)! } });
    return true;
  }

  /** Pohyb všech vozů ve frontách a doplňování prázdných míst jen mimo dohled. */
  update(dt: number, hour: number, camera: THREE.Vector3): void {
    this.ensureGraphFor();
    this.updateMotions(dt, camera);
    for (const stand of this.entries) {
      if (!stand.layout || !stand.slots.length) continue;
      const capacity = taxiStandQueueCapacity(stand.layout);
      const desired = Math.min(capacity, Math.round(stand.data.queueAhead * taxiDemandFactor(stand.data.demand, hour)));
      if (stand.queueCars.length >= desired) continue;
      stand.refillTimer = Math.max(0, stand.refillTimer - dt);
      if (stand.refillTimer > 0 || Math.hypot(camera.x - stand.x, camera.z - stand.z) < REFILL_DIST) continue;
      const index = stand.queueCars.length;
      if (stand.playerTaxi && stand.playerTaxi !== this.vm.current && !stand.playerTaxi.occupied) {
        const playerSlot = this.slot(stand, index + 1);
        if (playerSlot) this.vm.moveTaxiQueueVehicle(stand.playerTaxi, playerSlot.x, playerSlot.z, playerSlot.heading);
      } else if (stand.playerTaxi === this.vm.current) continue;
      const car = this.makeQueueCar(stand, index);
      stand.queueCars.push(car);
      stand.refillTimer = taxiQueueHeadway(stand.data.ridesPerHour, stand.data.demand, hour, this.ctx.gameMode);
    }
    this.stats.queueCars = this.entries.reduce((n, stand) => n + stand.queueCars.length, 0);
    this.stats.departing = [...this.motions.values()].filter((m) => !!m.departure).length;
  }

  private updateMotions(dt: number, camera: THREE.Vector3): void {
    for (const [vehicle, motion] of this.motions) {
      motion.elapsed += dt;
      if (motion.departure) {
        const traveled = Math.min(motion.departure.length, motion.elapsed * 8);
        const { points, cumulative } = motion.departure;
        let hi = 1;
        while (hi < cumulative.length && cumulative[hi] < traveled) hi++;
        const lo = Math.max(0, hi - 1), span = cumulative[hi] - cumulative[lo] || 1;
        const p = Math.min(1, Math.max(0, (traveled - cumulative[lo]) / span));
        const a = points[lo], b = points[Math.min(hi, points.length - 1)];
        const heading = a.heading + Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) * p;
        this.vm.moveTaxiQueueVehicle(vehicle, a.x + (b.x - a.x) * p, a.z + (b.z - a.z) * p, heading, Math.min(8, traveled > 3 ? 8 : traveled));
        if (traveled >= 30 && Math.hypot(camera.x - vehicle.pos.x, camera.z - vehicle.pos.z) > 280) {
          this.motions.delete(vehicle); this.vm.removeVehicle(vehicle);
        }
        continue;
      }
      const p = Math.min(1, motion.elapsed / motion.duration), smooth = p * p * (3 - 2 * p);
      const heading = motion.from.heading + Math.atan2(Math.sin(motion.to.heading - motion.from.heading), Math.cos(motion.to.heading - motion.from.heading)) * smooth;
      this.vm.moveTaxiQueueVehicle(vehicle,
        motion.from.x + (motion.to.x - motion.from.x) * smooth,
        motion.from.z + (motion.to.z - motion.from.z) * smooth, heading);
      if (p >= 1) { this.motions.delete(vehicle); vehicle.engineOn = false; }
    }
  }

  /** Zadní dveře na pravé straně, u zákazníka mimo vozovku fronty. */
  pickupPoint(vehicle: Vehicle): { x: number; z: number } {
    const co = Math.cos(vehicle.heading), si = Math.sin(vehicle.heading);
    return { x: vehicle.pos.x + co * 1.1 - si * 0.6, z: vehicle.pos.z - si * 1.1 - co * 0.6 };
  }

  /** Společná geometrie mobiliáře volá zdroje bez samostatného draw callu; značka je vždy nestínovaná. */
  collect(_cx: number, _cz: number, _margin: number, _add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {}
  collectUnshadowed(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    let drawn = 0;
    for (const post of this.postMeshes.values()) {
      if (Math.hypot(post.x - cx, post.z - cz) > MAX_DRAW_M + margin) continue;
      add(this.sign, post.x, post.y, post.z, post.h); drawn++;
    }
    this.stats.drawn = drawn;
    this.stats.tris = drawn * this.sign.verts / 3;
  }
}
