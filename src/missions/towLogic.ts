import { inPositionLimit } from '../geo/limits';
import { toLocal } from '../geo/proj';
import { distance2D, smoothstep } from '../core/util';
import { MissionRunner, type Point, type Mission, type Rating } from './MissionRunner';

const [x, z] = toLocal(50.115384248986906, 14.447886399681433);
// V herním povrchu stojí vůz 8 m uvnitř plochy, mimo kolizi u vjezdu.
export const TOW_DEPOT = { x, z: z - 8 };
export const TOW_HEADING = -1.55;
export const TOW_FEE = 3800; // úplný nucený odtah (SSHMP), bez parkovného
export const TOW_LIMIT = 12 * 60;
export const TOW_LOAD = 4;
export const TOW_UNLOAD = 3.5;
export const TOW_ID = 'tow-service';
export interface TowPose extends Point { heading: number; y?: number; tunnelId?: number }
export interface TowTarget extends TowPose { approach: Point }
export const dist = distance2D;
export const signedAngle = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));

export function relative(truck: TowPose, point: Point): Point {
  const x = point.x - truck.x, z = point.z - truck.z;
  const c = Math.cos(truck.heading), s = Math.sin(truck.heading);
  return { x: x * c - z * s, z: x * s + z * c };
}

export function aligned(truck: TowPose, target: TowPose): boolean {
  const p = relative(truck, target);
  return p.z >= -11 && p.z <= -8.8 && Math.abs(p.x) <= 4.9 &&
    Math.cos(truck.heading - target.heading) >= Math.cos(Math.PI / 6);
}

export const stop = (speed: number) => Math.abs(speed) < 0.35;
export const deliveryZone = { ...TOW_DEPOT, radius: 11 };
export function towMission(target: TowTarget) {
  return MissionRunner.accept(MissionRunner.offer({
    id: TOW_ID, kind: 'tow', vehicleId: TOW_ID, base: TOW_FEE, limit: TOW_LIMIT,
    objectives: [
      { kind: 'interactHold', at: { ...target, radius: 13 }, seconds: TOW_LOAD },
      { kind: 'interactHold', at: deliveryZone, seconds: TOW_UNLOAD },
    ],
  }), { kind: 'vehicle', id: TOW_ID });
}

/** Uložená škoda odtahu je celá na vozidle. MissionRunner ji při vyúčtování odečte právě jednou. */
export function resumeTow(job: NonNullable<TowSave['job']>): Mission {
  const { target, step, clock, roughEvents, damage } = job;
  return { ...towMission(target), step, clock, roughEvents, damage, vehicleDamage: damage };
}

/** Tarif bez spropitného. Srážky za jízdu i škodu řeší společné vyúčtování. */
export function rateTow(m: Mission): Rating {
  return { stars: m.clock <= m.limit * 0.8 ? 5 : 4, pay: TOW_FEE, tip: 0 };
}

export const BED_Y = 0.94;
export const CARGO_Z = -2.52;
export const DROP_Z = -10.3;

/** Pohyb v souřadnicích podvozku. Plošina má osu u čela, spojitý nájezd a při přepravě se nehýbe. */
export function winch(p: number, start: Point & { y: number; heading: number }) {
  const slide = -3.1 * smoothstep(0, 1, p / 0.18) * (1 - smoothstep(0, 1, (p - 0.80) / 0.20));
  const tilt = 0.17 * smoothstep(0, 1, (p - 0.14) / 0.14) * (1 - smoothstep(0, 1, (p - 0.69) / 0.15));
  const align = smoothstep(0, 1, (p - 0.08) / 0.26);
  const roll = smoothstep(0, 1, (p - 0.33) / 0.37);
  const bedZ = start.z + 3.1 + (CARGO_Z - (start.z + 3.1)) * roll;
  const support = smoothstep(0, 1, (bedZ + 6.35) / 1.15) * smoothstep(0, 1, (p - 0.33) / 0.12);
  return { tilt, slide, x: start.x * (1 - align),
    z: slide + Math.cos(tilt) * bedZ + (start.z - slide - Math.cos(tilt) * bedZ) * (1 - smoothstep(0, 1, p / 0.33)),
    y: start.y * (1 - support) + (BED_Y + Math.sin(tilt) * Math.max(-5.2, bedZ)) * support,
    pitch: -tilt * support,
    heading: signedAngle(start.heading) * (1 - align) };
}

export interface TowSave {
  v: 1;
  job?: { target: TowTarget; truck: TowPose; step: 0 | 1; clock: number; damage: number; roughEvents: number };
  lastSlot?: Point;
  completed: number;
}
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
function point(v: unknown): Point | undefined {
  if (obj(v) && finite(v.x) && finite(v.z) && inPositionLimit(v.x, v.z)) return { x: v.x, z: v.z };
}
function pose(v: unknown): TowPose | undefined {
  const p = point(v);
  if (p && obj(v) && finite(v.heading)) return { ...p, heading: signedAngle(v.heading) };
}

/** Vnořená verze: starý save bez odtahu má čistý dispečink, nezabírá společné číslo migrace. */
export function readTowSave(raw: unknown): TowSave {
  const empty: TowSave = { v: 1, completed: 0 };
  if (!obj(raw) || raw.v !== 1) return empty;
  const count = raw.completed;
  const previous = point(raw.lastSlot);
  const s = { ...empty, completed: finite(count) && count >= 0 ? Math.min(999999, Math.floor(count)) : 0,
    lastSlot: previous && distance2D(previous, TOW_DEPOT) < 650 ? previous : undefined };
  const j = raw.job;
  if (!obj(j)) return s;
  const target = pose(j.target), truck = pose(j.truck), approach = obj(j.target) ? point(j.target.approach) : undefined;
  if (!target || !approach || !truck || distance2D(target, TOW_DEPOT) > 650 || !aligned({ ...approach, heading: target.heading }, target) ||
    (j.step !== 0 && j.step !== 1) || !finite(j.clock) || j.clock < 0 || j.clock > TOW_LIMIT ||
    !finite(j.damage) || j.damage < 0 || j.damage > TOW_FEE || !finite(j.roughEvents) ||
    !Number.isSafeInteger(j.roughEvents) || j.roughEvents < 0 || j.roughEvents > TOW_LIMIT) return s;
  if (obj(j.truck) && finite(j.truck.y)) truck.y = j.truck.y;
  if (obj(j.truck) && finite(j.truck.tunnelId) && Number.isSafeInteger(j.truck.tunnelId) && j.truck.tunnelId > 0) truck.tunnelId = j.truck.tunnelId;
  return { ...s, job: { target: { ...target, approach }, truck, step: j.step, clock: j.clock, damage: j.damage, roughEvents: j.roughEvents } };
}
