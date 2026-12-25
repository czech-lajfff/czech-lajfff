// Rozměry volantu kabin Ultra na jednom místě: podle nich se staví věnec (interior.ts) a řidič na něj klade ruce.
import type { CarBody } from '../carSpecs';

/** sklon věnce volantu od svislice; nákladní kabina ho má položenější */
export const WHEEL_TILT = 0.38, TRUCK_TILT = 0.85;
export const wheelTilt = (body: CarBody): number => (body === 'fire' ? TRUCK_TILT : WHEEL_TILT);
/** poloměr ke středu tloušťky věnce v měřítku 1 (m) */
export const RIM_RADIUS = 0.182;
/** v osobním autě menší věnec nezakryje přístroje, v nákladním je větší */
export const rimScale = (body: CarBody): number => (body === 'fire' ? 1.2 : body === 'van' || body === 'responseVan' || body === 'ambulance' ? 1 : 0.9);
/** kolikrát se volant otočí víc než kola (shodně s carWheel v carMaterials.ts) */
export const STEER_RATIO = 5;
/** věnec pro pózu řidiče: natočení kladné doleva jako rejd kol */
export const steeringRim = (body: CarBody, steer: number): { radius: number; tilt: number; turn: number } =>
  ({ radius: RIM_RADIUS * rimScale(body), tilt: wheelTilt(body), turn: steer * STEER_RATIO });
