// Zkušební dráha pro vrstvu kol (src/physics/car): skutečný Rapier, rovina daná dotazem na zem, pevný krok 1/60 s.
import RAPIER from '@dimforge/rapier3d-compat';
import type { RBody, RWorld, Rapier } from '../../src/physics/PhysicsWorld';
import { HullContact, createCarBody } from '../../src/physics/car/carBody';
import { CarWheels, type GroundProbe } from '../../src/physics/car/CarWheels';
import type { DriverInput } from '../../src/physics/car/carControl';
import type { CarModel, Grip } from '../../src/physics/car/carModel';

export const DT = 1 / 60;
export interface Rig {
  world: RAPIER.World; body: RAPIER.RigidBody; car: CarWheels; hull: HullContact; input: DriverInput; t: number;
  /** jede, dokud `until` nevrátí true, nejvýš `seconds`; vrací uplynulý čas */
  run(seconds: number, each?: (r: Rig) => boolean | void): number;
  /** náklon (rad): 0 = na kolech */
  tilt(): number;
  heading(): number;
}

/** rovina ve výšce `height(x, z)` se sklonem z konečných rozdílů, přilnavost podle místa */
export const ground = (grip: Grip | ((x: number, z: number) => Grip), height: (x: number, z: number) => number = () => 0): GroundProbe =>
  (x, y, z, ux, uy, uz, max, out) => {
    let dist = (y - height(x, z)) / uy;
    for (let i = 0; i < 3; i++) dist = (y - height(x - ux * dist, z - uz * dist)) / uy;
    if (!(dist <= max) || dist < -0.5) return false;
    const px = x - ux * dist, pz = z - uz * dist, e = 0.05;
    const gx = (height(px + e, pz) - height(px - e, pz)) / (2 * e), gz = (height(px, pz + e) - height(px, pz - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
    out.dist = dist; out.nx = -gx / l; out.ny = 1 / l; out.nz = -gz / l;
    out.grip = typeof grip === 'function' ? grip(px, pz) : grip;
    return true;
  };

export function carRig(model: CarModel, probe: GroundProbe, speed = 0, y = model.cg): Rig {
  const world = new RAPIER.World({ x: 0, y: -9.80665, z: 0 });
  const body = createCarBody(RAPIER as unknown as Rapier, world as unknown as RWorld, model, 0, y, 0) as unknown as RAPIER.RigidBody;
  body.setLinvel({ x: 0, y: 0, z: speed }, true);
  const car = new CarWheels(model, body as unknown as RBody, probe);
  car.reset(speed);
  const hull = new HullContact(model, body as unknown as RBody, probe);
  const rig: Rig = {
    world, body, car, hull, t: 0, input: { pedal: 0, handbrake: false, steer: 0, device: 'keys' },
    run(seconds, each) {
      const t0 = rig.t;
      for (let i = Math.round(seconds / DT); i > 0; i--) { car.step(rig.input, DT); hull.step(DT); world.step(); rig.t += DT; if (each?.(rig)) break; }
      return rig.t - t0;
    },
    tilt() { const q = body.rotation(); return Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z)))); },
    heading() { const q = body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); },
  };
  return rig;
}
