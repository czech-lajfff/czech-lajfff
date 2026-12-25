// Auto z provozu po střetu (#1347): dostane stejné těleso a kola jako hráčovo auto, řidič brzdí a zbytek spočítá Rapier.
// Bez three.js; trasu, čekání a návrat do pruhu řeší `roads/Traffic.ts`.
import { CAR_GROUPS, type PhysicsWorld } from '../PhysicsWorld';
import type { CarSpec } from '../../vehicles/carSpecs';
import type { GroundProbe } from './CarWheels';
import { PlayerCar, type CarPose } from './PlayerCar';

/** nejvíc rozhýbaných aut najednou (docs/PHYSICS.md) */
export const MAX_CRASHED = 4;
/** od této rychlosti sbližování (m/s) se zasažené auto rozhýbe, slabší dotyk jen odtlačí */
export const CRASH_FROM = 1;
/** reakce řidiče (s): do té doby se jen kutálí */
const REACTION = 0.3;

export class CrashedCar {
  pitch = 0; roll = 0;
  /** jak dlouho auto stojí v klidu (s) */
  still = 0;
  private age = 0;
  private readonly y0: number;
  private readonly car: PlayerCar;

  /** `pose.speed` je rychlost těsně před střetem; samotný náraz spočítá engine v dalším kroku */
  constructor(physics: PhysicsWorld, spec: CarSpec, probe: (level: () => number) => GroundProbe, public pose: CarPose) {
    this.car = new PlayerCar(physics, spec, 0, probe(() => this.pose.y), pose);
    this.car.selfRighting = false;
    this.y0 = pose.y;
    // stěny města u hráče řeší `Vehicles.groundCollision`, tady je drží engine
    this.car.collider.setCollisionGroups(CAR_GROUPS);
  }

  /** převrácené auto se po chvíli postaví na kola */
  set selfRighting(on: boolean) { this.car.selfRighting = on; }
  get alive(): boolean { return this.car.alive; }
  get velocity(): { x: number; z: number } { return this.alive ? this.car.body.linvel() : { x: 0, z: 0 }; }
  /** úhel otočení kol zadní nápravy za sekundu, pro kresbu */
  get spin(): number { return this.car.wheels.axleSpin(false); }
  /** auto spadlo z nábřeží do vody nebo se nezastavilo: dál ho nepočítat */
  get lost(): boolean { return !this.alive || this.age > 15 || this.pose.y < this.y0 - 8; }
  get upright(): boolean { return Math.cos(this.pitch) * Math.cos(this.roll) > 0.8; }

  /** jednou za snímek: převezme stav po krocích fyziky a připraví brzdu na další */
  update(dt: number): void {
    if (!this.alive) return;
    const { car } = this, { to } = car.begin(this.pose);
    this.pose = car.settle(to, to);
    this.pitch = car.pitch; this.roll = car.roll;
    this.age += dt;
    const v = car.body.linvel(), w = car.body.angvel(), f = car.wheels.forward;
    car.input.pedal = this.age > REACTION && Math.abs(f) > 0.6 ? -Math.sign(f) : 0;
    this.still = Math.hypot(v.x, v.y, v.z) < 0.15 && Math.hypot(w.x, w.y, w.z) < 0.15 ? this.still + dt : 0;
  }

  dispose(): void { this.car.dispose(); }
}
