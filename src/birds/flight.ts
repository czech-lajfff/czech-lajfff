// Let ptáka (bez three.js): tíha, vztlak, odpor, mávání, vítr. Souřadnice simulace: x východ, y nahoru, z jih.
import type { BirdSpec } from './species';

export interface Vec { x: number; y: number; z: number }

export interface BirdControl {
  /** -1 střemhlav dolů … 1 vzhůru; 0 = klidný let */ pitch: number;
  /** -1 vlevo … 1 vpravo */ turn: number;
  /** síla mávání 0–1 */ flap: number;
  /** složení křídel 0–1 */ fold: number;
  /** třepotat se na místě (jen poštolka) */ hover: boolean;
}

export interface BirdState {
  pos: Vec; vel: Vec;
  /** kolmice k dráze se srovnanými křídly; drží směr i ve svislém letu */ up: Vec;
  /** náklon (rad), kladný doprava */ bank: number;
  /** složení křídel 0–1 (dorovnává řízení) */ fold: number;
  /** síly 0–1: ubývají máváním, jen mírně snižují výkon */ stamina: number;
  /** pro kreslení a zvuk: přetížení, vztlak nad mezí, vynaložené mávání, vzdušná rychlost */
  g: number; stalled: boolean; effort: number; airspeed: number;
  /** nespotřebovaný čas pevného kroku (s) */ rest: number;
}

export const GRAVITY = 9.81, AIR = 1.2;
/** pevný krok simulace (s) */
export const STEP = 1 / 120;
const SPAN_EFFICIENCY = 0.9, NEUTRAL: BirdControl = { pitch: 0, turn: 0, flap: 0, fold: 0, hover: false };

const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y + a.z * b.z;
const add = (a: Vec, b: Vec, s = 1): Vec => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
const scale = (a: Vec, s: number): Vec => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const length = (a: Vec): number => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vec, fallback: Vec): Vec => { const l = length(a); return l > 1e-6 ? scale(a, 1 / l) : fallback; };
const cross = (a: Vec, b: Vec): Vec => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Nejmenší ustálená rychlost s rozevřenými křídly (m/s). */
export const stallSpeed = (s: BirdSpec): number => Math.sqrt((2 * s.mass * GRAVITY) / (AIR * s.area * s.liftMax));
/** Mezní rychlost svislého pádu se složenými křídly (m/s). */
export const terminalSpeed = (s: BirdSpec): number => Math.sqrt((2 * s.mass * GRAVITY) / (AIR * s.bodyDrag));

/** Odpor (N) při dynamickém tlaku `q`, vztlaku `lift` a složení `fold`. */
export function dragForce(s: BirdSpec, q: number, lift: number, fold: number): number {
  const span = s.span * (1 - 0.6 * fold);
  return q * (s.bodyDrag + s.wingDrag * s.area * (1 - fold)) + (q > 1e-3 ? (lift * lift) / (q * Math.PI * span * span * SPAN_EFFICIENCY) : 0);
}

export function createBird(spec: BirdSpec, pos: Vec, heading = 0, speed = spec.trim): BirdState {
  return { pos: { ...pos }, vel: { x: Math.sin(heading) * speed, y: 0, z: Math.cos(heading) * speed }, up: { x: 0, y: 1, z: 0 },
    bank: 0, fold: 0, stamina: 1, g: 1, stalled: false, effort: 0, airspeed: speed, rest: 0 };
}

/** Posune simulaci o `dt` sekund pevnými kroky; výsledek nezávisí na snímkové frekvenci. */
export function advance(spec: BirdSpec, bird: BirdState, control: BirdControl, wind: Vec, dt: number): void {
  bird.rest += clamp(dt, 0, 0.25);
  while (bird.rest >= STEP - 1e-9) { step(spec, bird, control, wind); bird.rest -= STEP; }
}

export function step(spec: BirdSpec, b: BirdState, c: BirdControl = NEUTRAL, wind: Vec = { x: 0, y: 0, z: 0 }): void {
  const air = add(b.vel, wind, -1), v = length(air), weight = spec.mass * GRAVITY;
  const forward = unit(air, unit(b.vel, { x: 0, y: 0, z: 1 }));
  // kolmice „nahoru“ se nese s dráhou a mimo svislici se srovnává ke světové svislici
  let up = add(b.up, forward, -dot(b.up, forward));
  const level = add({ x: 0, y: 1, z: 0 }, forward, -forward.y);
  if (length(level) > 0.3) up = add(up, add(unit(level, up), up, -1), Math.min(1, 6 * STEP));
  b.up = unit(up, unit(level, { x: 0, y: 0, z: 1 }));
  const right = cross(forward, b.up);

  b.bank += clamp(clamp(c.turn, -1, 1) * spec.bank - b.bank, -spec.roll * STEP, spec.roll * STEP);
  // třepotání má přednost před složením: bez rozevřených křídel by nebylo čím
  b.fold += clamp((c.hover && spec.hover ? 0 : clamp(c.fold, 0, 1)) - b.fold, -5 * STEP, 5 * STEP);
  const liftDir = add(scale(b.up, Math.cos(b.bank)), right, Math.sin(b.bank));
  const q = 0.5 * AIR * v * v, area = spec.area * (1 - 0.65 * b.fold), strength = 0.7 + 0.3 * b.stamina;
  const flap = clamp(c.flap, 0, 1);
  let force: Vec = { x: 0, y: -weight, z: 0 };

  // požadovaný úhel dráhy: klid = klouzání s návratem na cestovní rychlost, při mávání vodorovně
  const gamma = Math.asin(clamp(forward.y, -1, 1)), pitch = clamp(c.pitch, -1, 1);
  const glide = -Math.atan(dragForce(spec, 0.5 * AIR * spec.trim ** 2, weight, 0) / weight);
  const settle = clamp((v - spec.trim) / spec.trim, -0.5, 0.5) * 0.35;
  const target = clamp((flap > 0 ? 0 : glide + settle) + pitch * (pitch > 0 ? 0.6 : Math.PI / 2), -Math.PI / 2, 0.8);
  const wanted = (Math.cos(gamma) * Math.cos(Math.min(Math.abs(b.bank), 1.45)) ** -1 + ((target - gamma) * 2.5 * v) / GRAVITY) * weight;
  const most = Math.min(q * area * spec.liftMax, spec.gMax * weight);
  // přetažení: chce se o hodně víc vztlaku, než křídlo při této rychlosti dá, a není to mez přetížení
  b.stalled = wanted > q * area * spec.liftMax * 1.15 && v < stallSpeed(spec) * 1.1;
  const lift = clamp(wanted, -0.4 * most, most) * (b.stalled ? 0.75 : 1);
  const drag = dragForce(spec, q, lift, b.fold) * (b.stalled ? 1.6 : 1);
  b.g = Math.abs(lift) / weight;
  force = add(add(force, liftDir, lift), forward, -drag);

  if (c.hover && spec.hover) {
    // třepotání: cílem je nulová rychlost vůči zemi; co nedá vztlak větru, doplní mávání
    const need = add({ x: 0, y: weight, z: 0 }, b.vel, -2 * spec.mass);
    const aero = add(force, { x: 0, y: weight, z: 0 });
    const rest = add(need, aero, -1), size = length(rest), cap = spec.thrust * strength * weight * 1.3 * (1 - b.fold);
    force = add(force, rest, size > cap ? cap / size : 1);
    b.effort = cap > 0 ? Math.min(1, size / cap) : 1;
  } else {
    b.effort = flap;
    if (flap > 0) {
      const thrust = Math.min(spec.thrust * weight, (spec.power * strength) / Math.max(v, 1)) * flap * (1 - b.fold);
      // pomalý pták máváním i zvedá (vzlet, sednutí)
      const slow = Math.max(0, 1 - v / (1.5 * stallSpeed(spec))) * flap * (1 - b.fold);
      force = add(add(force, forward, thrust), { x: 0, y: 1, z: 0 }, slow * spec.thrust * strength * weight);
    }
  }
  b.stamina = clamp(b.stamina + (b.effort > 0.1 ? -b.effort / 240 : 1 / 60) * STEP, 0, 1);
  b.vel = add(b.vel, force, STEP / spec.mass);
  b.pos = add(b.pos, b.vel, STEP);
  b.airspeed = length(add(b.vel, wind, -1));
}

/** Náraz do plochy s normálou `n`: odraz a zpomalení, pták se nezraní. */
export function bounce(b: BirdState, n: Vec): void {
  const into = dot(b.vel, n);
  if (into >= 0) return;
  b.vel = scale(add(b.vel, n, -1.4 * into), 0.5);
  b.fold = 0;
}
