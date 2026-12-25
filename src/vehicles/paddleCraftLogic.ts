import { boatDrift } from '../city/wind';
import { toLocal } from '../geo/proj';
import { RIVER_CURRENT_SPEED } from '../player/swim';
import { clamp01 } from '../core/util';

export type PaddleCraftKind = 'paddleboard' | 'rowboat';
export type PaddleRentalSite = 'yellow-baths' | 'slovanka';
export type RentalClosure = 'season' | 'hours' | 'weather';

/** Local rowboat geometry: hip root sits below the bench so the seated pelvis lands on its top face. */
export const ROWBOAT_SEAT_Y = 0.28;
/** Raises the gunwale while keeping the keel 0.24 m below the waterline. */
export const ROWBOAT_FREEBOARD = 0.10;

export interface RentalClock {
  month: number;
  weekday: number;
  hour: number;
  minute: number;
}

export interface WaterConditions {
  wind: number;
  rain: number;
  snow: number;
}

export interface RentalAvailability {
  open: boolean;
  rate: number | null;
  closesAt: number | null;
  reason?: RentalClosure;
}

export interface StrokeState {
  phase: number;
  count: number;
  /** SUP paddle side, or the rowboat oar side selected while steering (0 = both oars). */
  side: -1 | 0 | 1;
  active: boolean;
}

export interface StrokeMotion {
  power: number;
  bladeZ: number;
  bladeLift: number;
  shaftAngle: number;
  oarSweep: number;
}

export interface WaterVector { x: number; z: number }
export interface WaterSurface { water: boolean; level: number }

export const PADDLE_SPEEDS = {
  paddleboard: { maxSpeed: 1.2, acceleration: 1.5, strokeSeconds: 1.7 },
  rowboat: { maxSpeed: 1.45, acceleration: 1.35, strokeSeconds: 2.7 },
} as const;

/** Centre of the Railway Bridge at Výtoň; SUPs from Žluté lázně may not enter the restricted stretch to Jirásek Bridge. */
export const SUP_NORTH_LIMIT_Z = toLocal(50.067072, 14.413612)[1] + 3;
export const SUP_FALL_THRESHOLD = 1;

const HOUR = 3600;

export function rentalInSeason(site: PaddleRentalSite, month: number): boolean {
  return site === 'yellow-baths' ? month >= 5 && month <= 9 : month >= 4 && month <= 10;
}

/** Current first-hour rate from the published terms of each Prague rental site. */
export function rentalAvailability(site: PaddleRentalSite, clock: RentalClock, weather: WaterConditions): RentalAvailability {
  if (!rentalInSeason(site, clock.month)) return { open: false, rate: null, closesAt: null, reason: 'season' };

  const seconds = clock.hour * HOUR + clock.minute * 60;
  let rate: number | null = null;
  let closesAt: number | null = null;
  if (site === 'yellow-baths') {
    if (clock.weekday >= 1 && clock.weekday <= 5 && seconds >= 9 * HOUR && seconds < 17 * HOUR) {
      rate = 250;
      closesAt = 17 * HOUR;
    } else if (seconds >= 17 * HOUR && seconds < 22 * HOUR) {
      rate = 350;
      closesAt = 22 * HOUR;
    }
  } else if (seconds >= 11 * HOUR && seconds < 23 * HOUR) {
    rate = 300;
    closesAt = 23 * HOUR;
  }
  // Hire is charged hourly and the craft must be returned before closing.
  if (rate === null || closesAt === null || seconds + HOUR > closesAt)
    return { open: false, rate: null, closesAt, reason: 'hours' };

  // Conservative gameplay safety: Slovanka closes in adverse weather; both small craft share
  // a strong-wind limit (the game starts showing whitecaps at 8 m/s).
  if (weather.wind >= 8 || weather.snow > 0.1 || (site === 'slovanka' && weather.rain >= 0.65))
    return { open: false, rate: null, closesAt, reason: 'weather' };
  return { open: true, rate, closesAt };
}

/** Stroke timing: the power phase occupies the middle of the cycle; releasing the key returns the paddle to rest. */
export function advanceStroke(state: StrokeState, dt: number, active: boolean, kind: PaddleCraftKind,
  sideInput: -1 | 0 | 1 = 0): StrokeState {
  if (!active) return { ...state, phase: 0, active: false };
  const cycle = state.phase + Math.max(0, dt) / PADDLE_SPEEDS[kind].strokeSeconds;
  const completed = Math.floor(cycle);
  const count = state.count + completed;
  const side = kind === 'rowboat' ? sideInput : sideInput || (Math.floor((count + (cycle - completed >= 0.66 ? 1 : 0)) / 4) % 2 === 0 ? -1 : 1); // strana se mění už po záběru, při přenosu
  return { phase: cycle - completed, count, side, active: true };
}

export function strokePower(phase: number, active = true): number {
  if (!active || phase < 0.12 || phase >= 0.62) return 0;
  return Math.sin(Math.PI * clamp01((phase - 0.12) / 0.5));
}

/** Local blade and oar-handle positions for the same phase used by the avatar animation. */
export function strokeMotion(phase: number, active: boolean): StrokeMotion {
  if (!active) return { power: 0, bladeZ: 0.35, bladeLift: 0.55, shaftAngle: -0.2, oarSweep: 0.78 };
  const p = clamp01(phase);
  if (p < 0.12) return { power: 0, bladeZ: 0.9, bladeLift: 0, shaftAngle: -0.22, oarSweep: -0.72 };
  if (p < 0.62) {
    const k = (p - 0.12) / 0.5;
    return { power: Math.sin(Math.PI * k), bladeZ: 0.9 - 1.65 * k, bladeLift: 0,
      shaftAngle: -0.22 + 0.42 * k, oarSweep: -0.72 + 1.44 * k };
  }
  if (p < 0.74) return { power: 0, bladeZ: -0.75, bladeLift: 0.05, shaftAngle: 0.2, oarSweep: 0.72 };
  const k = (p - 0.74) / 0.26;
  return { power: 0, bladeZ: -0.75 + 1.65 * k, bladeLift: Math.sin(Math.PI * k) * 0.48,
    shaftAngle: 0.2 - 0.42 * k, oarSweep: 0.72 - 1.44 * k };
}

/** Accumulated SUP balance exposure; kneeling reduces the load and calm conditions restore balance. */
export function paddleboardBalance(exposure: number, dt: number, wind: number, wake: number,
  steering: number, speed: number, kneeling: boolean): number {
  const windLoad = clamp01((wind - 4) / 8) * 0.5;
  const wakeLoad = clamp01(wake) * 0.7;
  const turnLoad = clamp01(Math.abs(steering) * Math.abs(speed) / 1.2) * 0.25;
  const balance = kneeling ? 0.65 : 0.2;
  return Math.max(0, Math.min(SUP_FALL_THRESHOLD, exposure + (windLoad + wakeLoad + turnLoad - balance) * Math.max(0, dt)));
}

/** Ground speed: stroke relative to the water, the same current model as swimmers, and wind drift from wind.ts. */
export function waterCraftVelocity(speed: number, heading: number, flow: WaterVector,
  windDirection: WaterVector, windSpeed: number): WaterVector {
  const drift = boatDrift(windSpeed);
  return {
    x: Math.sin(heading) * speed + flow.x * RIVER_CURRENT_SPEED + windDirection.x * drift,
    z: Math.cos(heading) * speed + flow.z * RIVER_CURRENT_SPEED + windDirection.z * drift,
  };
}

/** A weir or closed lock separates water levels and stops the craft. */
export function waterLevelBarrier(from: WaterSurface, to: WaterSurface): boolean {
  return !to.water || (from.water && Math.abs(to.level - from.level) > 0.3);
}

/** Blocks only the northbound SUP route from Žluté lázně into the restricted waterway. */
export function paddleboardNorthBoundary(site: PaddleRentalSite, currentZ: number, nextZ: number) {
  if (site !== 'yellow-baths') return { z: nextZ, blocked: false, warn: false };
  const blocked = nextZ < SUP_NORTH_LIMIT_Z;
  return {
    z: blocked ? Math.max(currentZ, SUP_NORTH_LIMIT_Z) : nextZ,
    blocked,
    warn: nextZ <= SUP_NORTH_LIMIT_Z + 30 && nextZ < currentZ,
  };
}
