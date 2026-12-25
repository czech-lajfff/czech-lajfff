// Místo kormidelníka na motorovém člunu Ultra. Jen rozměry bez geometrie: čte je i hlavní vlákno (póza a pohled z očí).
import { RIM_RADIUS, STEER_RATIO } from './steeringRim';

type V3 = readonly [number, number, number];

export const BOAT_KEY = 'motorboat';
/** volant na pravoboku (řidič sedí vpravo), sklon věnce a jeho měřítko */
export const HELM: { hub: V3; tilt: number; scale: number } = { hub: [-0.55, 1.17, 0.86], tilt: 0.62, scale: 0.95 };
/** kořen sedící postavy a místo chodidel vůči němu (výška podlahy, dopředu) */
export const HELM_SEAT: V3 = [-0.55, 0.74, 0.36];
export const DECK_Y = 0.28;
/** kloub plynové páky a její výkyv na plný plyn (rad) */
export const THROTTLE: { at: V3; swing: number } = { at: [-0.93, 1.06, 0.92], swing: 0.7 };
/** věnec pro ruce kormidelníka: natočení kladné doleva jako rejd */
export const helmRim = (steer: number): { radius: number; tilt: number; turn: number } =>
  ({ radius: RIM_RADIUS * HELM.scale, tilt: HELM.tilt, turn: steer * STEER_RATIO });
