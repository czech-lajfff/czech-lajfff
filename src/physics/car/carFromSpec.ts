// Převod karoserie z `carSpecs.ts` na jízdní model. Hmotnost, výkon, těžiště, rozvor, rozchod a kola jsou z tabulky;
// co v ní není (moment, převody, odpor vzduchu, setrvačnost, pružení), se dopočítá podle třídy vozidla.
import type { CarBody, CarSpec } from '../../vehicles/carSpecs';
import { centreOfGravityHeightM, vehicleMassKg } from '../../vehicles/roadPhysics';
import { FAMILY_CAR as REF, type CarModel } from './carModel';

type DriveClass = Pick<CarModel, 'gears' | 'final' | 'rpm' | 'eff' | 'grip' | 'brakeG' | 'suspHz' | 'roll' | 'driveFront'> & {
  /** moment na kilowatt výkonu (N·m/kW), součinitel odporu, násobek setrvačnosti kola */
  torquePerKw: number; cd: number; wheel: number;
};
const PETROL: DriveClass = { gears: REF.gears, final: REF.final, rpm: REF.rpm, eff: REF.eff, grip: 1, brakeG: 1.6, suspHz: 1.4, roll: 0.011, driveFront: 1, torquePerKw: 2.3, cd: 0.28, wheel: 1 };
const TALL: DriveClass = { ...PETROL, cd: 0.32, suspHz: 1.5 };
// naftová dodávka: 110 kW a 340 N·m, stejné rychlosti na převod při nižších otáčkách
const DIESEL: DriveClass = { ...PETROL, rpm: [1300, 4000], final: REF.final * 4000 / 5900, grip: 0.92, suspHz: 1.6, torquePerKw: 3.1, cd: 0.35, wheel: 1.3 };
// Nákladní vůz: osm stupňů od 8 do 90 km/h, kde ho drží omezovač. Účinnost zahrnuje i přerušení tahu při řazení.
const HEAVY: DriveClass = {
  gears: Array.from({ length: 8 }, (_, i) => 11.4 ** (1 - i / 7)), final: 3.02, rpm: [1000, 2300], eff: 0.58,
  grip: 0.62, brakeG: 1, suspHz: 1.6, roll: 0.008, driveFront: 0, torquePerKw: 6.2, cd: 0.65, wheel: 4,
};
const CLASS: Readonly<Record<CarBody, DriveClass>> = {
  hatchback: PETROL, coupe: PETROL, liftback: PETROL, sedan: PETROL, estate: PETROL, taxi: PETROL, police: PETROL, mpv: TALL, suv: { ...TALL, driveFront: 0.5, eff: 0.82, torquePerKw: 2.05 },
  van: DIESEL, responseVan: DIESEL, ambulance: { ...DIESEL, cd: 0.42 }, fire: HEAVY, wasteTruck: HEAVY,
};

/**
 * Průměr otáčení v metrech podle výrobců vozů stejné třídy (zdroje v docs/PHYSICS.md); kupé, sanitka a svozový vůz jsou odhad.
 * `maxSteerAngleRad` z tabulky by osobním autům dal 12–13 m místo 10,4–11,5 m a hasičům 22 m místo 16,8 m.
 */
export const TURNING_CIRCLE: Readonly<Record<CarBody, number>> = {
  hatchback: 10.7, coupe: 10.7, liftback: 10.4, sedan: 10.4, estate: 10.4, taxi: 10.4, police: 10.4, mpv: 11.5, suv: 11.2,
  van: 11.9, responseVan: 13.2, ambulance: 13.6, fire: 16.8, wasteTruck: 18,
};

/** úhel řízení, při kterém vnější přední kolo opíše kružnici daného průměru */
const steerFor = (circle: number, wheelbase: number, track: number): number =>
  Math.atan(wheelbase / (Math.sqrt((circle / 2 - 0.1) ** 2 - wheelbase ** 2) - track / 2));

export function carFromSpec(s: CarSpec, payloadKg = 0): CarModel {
  const c = CLASS[s.body], mass = vehicleMassKg(s, payloadKg), cg = centreOfGravityHeightM(s, payloadKg);
  // druhá zadní náprava se počítá společně s první uprostřed mezi nimi
  const rear = s.extraAxleZ === undefined ? -s.axleZ : (s.extraAxleZ - s.axleZ) / 2;
  const wheelbase = s.axleZ - rear, track = s.track * 2, clearance = s.shape.sill * 0.55;
  const { length: L, width: W, height: H } = s, r = s.wheelRadius / REF.wheelR;
  return {
    mass, cg, wheelbase, track, clearance, front: 0.5, cgZ: (s.axleZ + rear) / 2,
    half: [W / 2, (H - clearance) / 2, L / 2],
    // plný kvádr krát poměr, který u referenčního auta dává typické hodnoty třídy
    inertia: [0.76 * mass * (L * L + H * H) / 12, 0.8 * mass * (L * L + W * W) / 12, 0.81 * mass * (W * W + H * H) / 12],
    wheelR: s.wheelRadius, wheelI: REF.wheelI * r ** 4 * c.wheel,
    maxSteer: steerFor(TURNING_CIRCLE[s.body], wheelbase, track),
    suspHz: c.suspHz, suspDamp: REF.suspDamp, bump: REF.bump, lenMin: REF.lenMin,
    // stabilizátor roste s klopným momentem, ať se vysoká auta v zatáčce nakloní zhruba stejně
    antiRoll: REF.antiRoll * mass * cg / (REF.mass * REF.cg) * (REF.track / track) ** 2,
    torque: c.torquePerKw * s.powerKw, power: s.powerKw * 1000, eff: c.eff, gears: c.gears, final: c.final * r, rpm: c.rpm,
    cdA: c.cd * 0.84 * W * H, roll: c.roll, brakeG: c.brakeG, brakeFront: REF.brakeFront, driveFront: c.driveFront, grip: c.grip,
  };
}
