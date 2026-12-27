// Worker karoserií Ultra: jedna podrobná karoserie trvá stovky milisekund, na hlavním vláknu by hra zaškubala.
import type { CarBody, OPEN_TENDER } from '../carSpecs';
import { BOAT_KEY } from './boatHelm';
import { PLANE_KEY, PLANE_UP } from './planeCabin';
import { COACHES } from './coachTypes';
import { keepPart, packBoat, packCab, packCoach, packFleet, packPlane, packShell, type PackedShell, type ShellLevel, type ShellPart } from './shellPack';
import { WORK_CABS, type WorkCab } from './workCabs';

const pack = (body: string, level: ShellLevel): PackedShell => body === BOAT_KEY ? packBoat(level) : body === PLANE_KEY || body === PLANE_UP ? packPlane(body, level) : body in COACHES ? packCoach(body, level)
  : body in WORK_CABS ? packCab(body as WorkCab) : packShell(body as CarBody | typeof OPEN_TENDER, level);
const port = self as unknown as Worker;
port.onmessage = (ev: MessageEvent<[string, ShellLevel, ShellPart?][]>) => {
  const fleet = packFleet(ev.data.map(([body, level, only]) => keepPart(pack(body, level), only)), true);
  port.postMessage(fleet, [fleet.solid.mesh, fleet.glass.mesh].flatMap((m) => Object.values(m).map((a: { buffer: ArrayBuffer }) => a.buffer)));
};
