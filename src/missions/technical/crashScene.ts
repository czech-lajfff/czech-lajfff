import { DoubleSide, type Material, Mesh, MeshStandardMaterial } from 'three';
import type { Weather } from '../../city/Weather';
import { footSegs } from '../../city/StreetFurniture';
import type { GameCtx } from '../../core/ctx';
import { generatePerson } from '../../people/generator';
import { vehicleSeatY } from '../../people/vehiclePeopleLogic';
import { Avatar } from '../../player/Avatar';
import { recordCarImpact } from '../../vehicles/carDamage';
import { Vehicle, type VehicleManager } from '../../vehicles/Vehicles';
import { makeStretcher } from '../AmbulanceScene';
import { crashedGlass, SPEC } from './crashCar';
import type { JobScene } from './types';

const KEY = 'crash-site';
/** Kroky, od kterých jsou pryč skla a od kterých leží pacient na nosítkách. */
const GLASS_OUT = 3, ON_BED = 5;
/** Naražený vůz před přídí, sanitka za zásahem (m podél ulice). */
const OTHER_Z = 4.05, AMBULANCE_Z = -8.6;
const BED = { x: 2.35, z: 0.35 }, BED_Y = 0.65;

/** Lidé a vozy kolem vyproštění: řidič v kabině, záchranář u něj a potom s ním u nosítek. Nikdo není viditelně zraněný. */
export class CrashScene implements JobScene {
  private readonly glass: Mesh;
  private readonly stretcher: Mesh;
  private readonly cars: Vehicle[];
  private readonly patient: Avatar;
  private readonly medic: Avatar;
  private readonly seatY: number;
  private onBed = false;

  constructor(private readonly ctx: GameCtx, w: Weather, private readonly at: { x: number; z: number; heading: number }, private readonly vehicles: VehicleManager, seed: number) {
    const dress = { temp: w.temp, rain: w.p.rain, snow: w.p.snow, snowCover: w.snowCover, month: ctx.time.today.m };
    this.glass = new Mesh(crashedGlass(), new MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.35, roughness: 0.18, depthWrite: false, side: DoubleSide }));
    this.glass.name = 'crash-glass';
    this.place(this.glass, 0, 0, 0.07);
    const other = this.car('car', OTHER_Z), ambulance = this.car('ambulance', AMBULANCE_Z);
    // Náraz zezadu: promáčknutá záď, rozbitá světla a výstražné blinkry.
    recordCarImpact(other.damage, other.carSpec!, 11, -Math.sin(at.heading), -Math.cos(at.heading), at.heading);
    other.model.setDamage?.();
    ambulance.beacons = true;
    this.cars = [other, ambulance];
    this.stretcher = makeStretcher();
    this.place(this.stretcher, BED.x, BED.z - 1.9);
    ctx.scene.add(this.glass, this.stretcher);

    const look = generatePerson(seed * 7919, dress, 'adult');
    this.patient = Avatar.fromLook(look);
    this.patient.root.name = 'crash-patient';
    this.seatY = vehicleSeatY(SPEC, look);
    this.place(this.patient.root, SPEC.cockpit.driverX, SPEC.cockpit.seatZ, 0.07 + this.seatY, true);
    this.medic = Avatar.fromLook(generatePerson(seed * 7919 + 1, dress, 'adult'));
    this.medic.setDuty('ems');
    this.medic.root.name = 'crash-medic';
    ctx.scene.add(this.patient.root, this.medic.root);
    this.step(0);

    const y = ctx.collision.standAt(at.x, at.z);
    ctx.collision.addSegs(KEY, [{ x: at.x, z: at.z, spec: SPEC }, ...this.cars.map(v => ({ x: v.pos.x, z: v.pos.z, spec: v.carSpec! }))]
      .flatMap(({ x, z, spec }) => footSegs(x, z, at.heading, spec.width / 2, spec.length / 2, y - 0.6, y + 1.7)));
  }

  /** Skutečný vůz hry (v Ultra podrobná karoserie), do kterého se nedá nastoupit. */
  private car(kind: 'car' | 'ambulance', z: number): Vehicle {
    const p = this.world(0, z), v = new Vehicle(kind, p.x, p.z, this.at.heading, kind === 'car' ? '#a8433a' : '#ffffff', true, kind === 'car' ? 'hatchback' : kind);
    v.queueOnly = true;
    this.vehicles.addVehicle(v, this.ctx.collision.standAt(p.x, p.z));
    return v;
  }

  private world(x: number, z: number) {
    const s = Math.sin(this.at.heading), c = Math.cos(this.at.heading);
    return { x: this.at.x + c * x + s * z, z: this.at.z - s * x + c * z };
  }

  /** Umístí předmět v souřadnicích zásahu; `inCar` bere výšku terénu pod středem vozu. */
  private place(o: Mesh | Avatar['root'], x: number, z: number, lift = 0, inCar = false, turn = 0): void {
    const p = this.world(x, z), base = inCar ? this.at : p;
    o.position.set(p.x, this.ctx.collision.standAt(base.x, base.z) + lift, p.z);
    o.rotation.y = this.at.heading + turn;
  }

  step(step: number): void {
    this.glass.visible = step < GLASS_OUT;
    this.onBed = step >= ON_BED;
    if (this.onBed) {
      this.place(this.stretcher, BED.x, BED.z);
      this.place(this.patient.root, BED.x, BED.z);
      this.patient.setWork({ surface: BED_Y, handsOn: 'belly' });
      // Záchranář stojí na vzdálenější straně nosítek čelem k pacientovi.
      this.place(this.medic.root, BED.x + 0.75, BED.z + 0.1, 0, false, -Math.PI / 2);
    } else {
      // U okna spolujezdce zůstává s řidičem v kontaktu a nepřekáží práci u jeho dveří.
      this.place(this.medic.root, -1.4, SPEC.cockpit.seatZ, 0, false, Math.PI / 2);
    }
  }

  update(dt: number): void {
    this.patient.animate(dt, 0, this.onBed ? 'lie' : 'sit');
    this.medic.animate(dt, 0, 'ground');
  }

  dispose(): void {
    this.ctx.collision.removeTile(KEY);
    this.patient.dispose();
    this.medic.dispose();
    for (const v of this.cars) this.vehicles.removeVehicle(v);
    for (const m of [this.glass, this.stretcher]) { m.removeFromParent(); m.geometry.dispose(); }
    (this.glass.material as Material).dispose();
    (this.stretcher.material as Material).dispose();
  }
}
