// Rozdělaná dávka kurýra v uložené pozici (#255): zbývající zastávky, hodiny zakázky a vozidlo. Hotové zastávky už jsou
// vyplacené, ukládá se jen jejich počet. Poškozený záznam se zahodí celý.
import { PASSENGER_BODIES, type CarBody } from '../vehicles/carSpecs';
import { POSITION_LIMIT } from '../geo/limits';
import type { DrivingLoss } from '../missions/rating';

export const RUN_VEHICLES = ['van', 'ebike', 'cargoBike', 'car'] as const;
const SAVED_VEHICLES = [...RUN_VEHICLES, 'ownCar', 'ownVan'] as const;
export interface RunStop {
  x: number; z: number;
  /** adresa zákazníka; bez čísla jen ulice */
  street: string; number?: string;
  bags: number;
  /** termín na hodinách zakázky (s) */
  limit: number;
  base: number;
  /** stáří jídla (s) a teplota okolí při převzetí */
  age: number; ambientC: number;
  /** domluvené okno v `time.abs` */
  window?: { from: number; to: number; service: number };
}
export interface CourierRun {
  groceries: boolean; basket: boolean; realistic: boolean;
  shop: { x: number; z: number; kind: string };
  /** náklad už je převzatý */
  loaded: boolean;
  /** Taška z dodávky už je v ruce na cestě ke dveřím. */
  carrying?: boolean;
  done: number;
  /** odpracované sekundy zakázky a doba přípravy u výdeje */
  clock: number; prep: number;
  /** `time.abs` uložení: o dobu mimo simulaci se okna posunou */
  at: number;
  /** nárazy, prudké manévry a škoda, které sníží nejbližší předání; bez nich chybí */
  loss?: DrivingLoss;
  /** první je rozdělaná zastávka */
  stops: RunStop[];
  vehicle?: { kind: typeof SAVED_VEHICLES[number]; body?: CarBody; x: number; y: number; z: number; h: number };
}

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && v >= lo && v <= hi;
const whole = (v: unknown, lo: number, hi: number): v is number => num(v, lo, hi) && Number.isInteger(v);
const place = <T extends Record<string, unknown>>(v: T): v is T & { x: number; z: number } => num(v.x, -POSITION_LIMIT, POSITION_LIMIT) && num(v.z, -POSITION_LIMIT, POSITION_LIMIT);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const DAY = 86_400, ABS = 1e11;

function readLoss(l: unknown): DrivingLoss | undefined {
  if (!obj(l) || !whole(l.roughEvents, 0, 1e4) || !whole(l.impacts, 0, 1e4) || !whole(l.redLights, 0, 1e4) ||
      !num(l.vehicleDamage, 0, 1e7) || !num(l.propertyDamage, 0, 1e7)) return;
  return { roughEvents: l.roughEvents, impacts: l.impacts, redLights: l.redLights, vehicleDamage: l.vehicleDamage, propertyDamage: l.propertyDamage };
}

function readStop(s: unknown): RunStop | undefined {
  if (!obj(s) || !place(s) || !text(s.street, 120) || !whole(s.bags, 1, 9) || !num(s.limit, 0, DAY) || !whole(s.base, 0, 5000) ||
      !num(s.age, 0, DAY) || !num(s.ambientC, -50, 60)) return;
  const w = s.window;
  if (w !== undefined && (!obj(w) || !num(w.from, 0, ABS) || !num(w.to, w.from, w.from + DAY) || !num(w.service, 0, 3600))) return;
  return { x: s.x, z: s.z, street: s.street, ...(text(s.number, 24) ? { number: s.number } : {}), bags: s.bags, limit: s.limit, base: s.base,
    age: s.age, ambientC: s.ambientC, ...(w ? { window: { from: w.from as number, to: w.to as number, service: w.service as number } } : {}) };
}

export function readCourierRun(r: unknown): CourierRun | undefined {
  if (!obj(r) || !obj(r.shop) || !place(r.shop) || !text(r.shop.kind, 40) || !whole(r.done, 0, 9) || !num(r.clock, 0, DAY) ||
      !num(r.prep, 0, 3600) || !num(r.at, 0, ABS) || !Array.isArray(r.stops) || r.stops.length < 1 || r.stops.length > 9) return;
  const stops = r.stops.flatMap((s) => readStop(s) ?? []);
  if (stops.length !== r.stops.length || (r.done > 0 && r.loaded !== true)) return;
  const v = r.vehicle, kind = obj(v) ? SAVED_VEHICLES.find((k) => k === v.kind) : undefined;
  const vehicle: CourierRun['vehicle'] = obj(v) && kind && place(v) && num(v.y, -50, 1000) && num(v.h, -Math.PI, Math.PI) ? { kind, x: v.x, y: v.y, z: v.z, h: v.h } : undefined;
  if (v !== undefined && !vehicle) return;
  if (vehicle && obj(v) && v.body !== undefined) {
    const body = PASSENGER_BODIES.find(([b]) => b === v.body)?.[0];
    if (!body || kind !== 'car') return;
    vehicle.body = body;
  }
  // velký nákup leží v dodávce, bez ní dávka nemá náklad
  if (r.groceries === true && vehicle?.kind !== 'van' && vehicle?.kind !== 'ownVan') return;
  const loss = readLoss(r.loss);
  if (r.loss !== undefined && !loss) return;
  return { groceries: r.groceries === true, basket: r.basket === true, realistic: r.realistic !== false,
    shop: { x: r.shop.x, z: r.shop.z, kind: r.shop.kind }, loaded: r.loaded === true, done: r.done, clock: r.clock, prep: r.prep, at: r.at,
    ...(r.groceries === true && r.loaded === true && r.carrying === true ? { carrying: true } : {}),
    stops, ...(loss ? { loss } : {}), ...(vehicle ? { vehicle } : {}) };
}

/** Po návratu: okna i hodiny pokračují tam, kde skončily, doba mimo simulaci zákazníkům neuteče. */
export function shiftRun(run: CourierRun, now: number): CourierRun {
  const away = now - run.at;
  return { ...run, at: now, stops: run.stops.map((s) => (s.window ? { ...s, window: { ...s.window, from: s.window.from + away, to: s.window.to + away } } : s)) };
}
