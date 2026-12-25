// Úchop volantu a místo pro nohy řidiče vůči jeho sedadlu; stejné pro vlastní i cizí auto, zvenku i z kabiny.
import type { RideRig } from '../player/avatarPose';
import type { CarSpec } from './carSpecs';
import { steeringRim } from './ultra/steeringRim';

/** věnec jednoduché kabiny (cockpit.ts): svislý a s koly se neotáčí */
const PLAIN_RIM = { radius: 0.19, tilt: 0, turn: 0 };

/** `seatY` = výška, ve které postava sedí; `ultra` = vůz má podrobnou karoserii s otočným volantem */
export function driverRig(spec: CarSpec, seatY: number, steer: number, ultra: boolean): RideRig {
  const { wheel: [, y, z], seatZ } = spec.cockpit;
  return {
    crank: null, crankR: 0, grip: null, recline: 0.04,
    wheelGrip: [0.18, y - seatY, z - seatZ], wheelRim: ultra ? steeringRim(spec.body, steer) : PLAIN_RIM,
    footwell: [Math.max(0.16, spec.shape.sill + 0.07) - seatY, z - seatZ + 0.28],
  };
}
