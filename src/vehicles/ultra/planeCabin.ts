// Místo pilota v letadle Ultra. Jen rozměry bez geometrie: čte je i hlavní vlákno (póza, pohled z očí, displej).
import { RIM_RADIUS, STEER_RATIO } from './steeringRim';

type V3 = readonly [number, number, number];

/** letadlo s vysunutým a se zataženým podvozkem */
export const PLANE_KEY = 'plane', PLANE_UP = 'plane-up';
export type PlaneKey = typeof PLANE_KEY | typeof PLANE_UP;
/** řízení před levým sedadlem (+x je vlevo), sklon a měřítko vůči volantu auta */
export const YOKE: { hub: V3; tilt: number; scale: number } = { hub: [0.28, 1.36, 0.83], tilt: 0.16, scale: 0.84 };
/** natočení řízení na plné vychýlení křidélek (rad) */
export const YOKE_TURN = 0.9;
/** kořen sedící postavy a výška podlahy */
export const PILOT_SEAT: V3 = [0.28, 0.98, 0.33];
export const CABIN_FLOOR = 0.76;
/** kloub plynové páky na pultu mezi sedadly a její výkyv na plný plyn */
export const POWER_LEVER: { at: V3; swing: number } = { at: [0, 1.17, 0.93], swing: 0.75 };
/** letový displej: střed, rozměr a sklon */
export const FLIGHT_DISPLAY: { at: V3; size: readonly [number, number]; tilt: number } = { at: [0.28, 1.47, 1.022], size: [0.28, 0.175], tilt: 0.12 };
/** rejd, který dávka aut převede na natočení řízení; `roll` 1 = plně doleva */
export const yokeSteer = (roll: number): number => roll * YOKE_TURN / STEER_RATIO;
/** věnec pro ruce podle rejdu z `yokeSteer` */
export const yokeRim = (steer: number): { radius: number; tilt: number; turn: number } => ({ radius: RIM_RADIUS * YOKE.scale, tilt: YOKE.tilt, turn: steer * STEER_RATIO });
