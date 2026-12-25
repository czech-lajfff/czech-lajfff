// Kabiny pracovních vozů v Ultra z místa řidiče: odtahový, svozový a vozy údržby mají zvenku vlastní jednoduchý model,
// uvnitř dostane hráč plnou nákladní kabinu (truckCab.ts). Jen rozměry a kotvy, bez geometrie: čte je i hlavní vlákno.
import { BODY_SPECS, type CarSpec } from '../carSpecs';

export type WorkCab = 'cab-tow' | 'cab-waste' | 'cab-service';
export interface WorkCabSpec {
  /** vůz v souřadnicích, ve kterých se kabina staví (výšky hasičského vozu) */
  build: CarSpec;
  /** posun kabiny nahoru proti hasičskému vozu, její délka, výška střechy a střed předního kola v souřadnicích stavby (m) */
  lift: number; len: number; top: number; axleY: number;
  /** sedadlo, volant a oči řidiče v souřadnicích vozu */
  spec: CarSpec;
  /** díly původního modelu před touto rovinou nahradí kabina (z, m) */
  rear: number;
}

/** `front` = čelo kabiny a `axle` = přední náprava (z vozu, m), `seat` = výška sedáku nad vozovkou */
function workCab(front: number, width: number, axle: number, wheel: number, seat: number, len: number, height: number, rear: number): WorkCabSpec {
  const fire = BODY_SPECS.fire, f = fire.cockpit, lift = +(seat - fire.seatY).toFixed(3), dz = front - fire.length / 2, driverX = +(width * 0.17).toFixed(3);
  const [, headY] = fire.lights.head[1], hx = width / 2 - 0.28;
  const build: CarSpec = {
    ...fire, length: front * 2, width, axleZ: axle, wheelRadius: wheel, beacon: undefined,
    lights: { ...fire.lights, head: [[-hx, headY, front + 0.01], [hx, headY, front + 0.01]] },
    cockpit: {
      ...f, driverX, seatZ: f.seatZ + dz, camera: [driverX, f.camera[1], f.camera[2] + dz], wheel: [driverX, f.wheel[1], f.wheel[2] + dz],
      dashboard: [0, f.dashboard[1], f.dashboard[2] + dz],
    },
  };
  // čelní sklo a střecha skutečné kabiny (`front` v truckCab.ts), podle nich v ní neprší ani nesněží (`dryCabin`)
  const sill = build.shape.sill + lift, belt = build.shape.belt + lift, glass = height - 0.12 - belt;
  const windshield = { ...f.windshield, lower: [front, belt, 0] as const, upper: [front - 0.11 * glass - 0.05 * glass ** 2, belt + glass, 0] as const };
  const c = build.cockpit, up = ([x, y, z]: readonly [number, number, number]): [number, number, number] => [x, y + lift, z];
  return {
    build, lift, len, top: height - lift, axleY: wheel - lift, rear,
    spec: { ...build, seatY: seat, shape: { ...build.shape, sill, belt, roof: height }, cockpit: { ...c, windshield, camera: up(c.camera), wheel: up(c.wheel), dashboard: up(c.dashboard) } },
  };
}

/** čelo, šířka, kola a výška podle modelů towModel.ts, carGeometry.ts (`wasteTruckBody`) a maintenanceModel.ts */
export const WORK_CABS: Readonly<Record<WorkCab, WorkCabSpec>> = {
  'cab-tow': workCab(2.36, 2.18, 1.42, 0.4, 1.15, 2.1, 2.42, 0.05),
  'cab-waste': workCab(4.1, 2.5, 2.05, 0.48, 1.7, 2.3, 3.06, 1.44),
  // malý vůz údržby: sedí se níž a strop je těsně nad hlavou
  'cab-service': workCab(2.29, 1.86, 1.55, 0.34, 0.9, 1.7, 2.04, -0.6),
};
export const WORK_CAB_KEYS = Object.keys(WORK_CABS) as WorkCab[];
