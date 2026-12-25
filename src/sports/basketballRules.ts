import type { PitchRec } from '../data/types';

/** Rozměry míče a koše pro dospělý míč velikosti 7 (FIBA Equipment 2026). */
export const BASKETBALL_BALL_RADIUS = 0.12;
export const BASKETBALL_BALL_MASS = 0.6;
/** e = odmocnina z předepsaného poměru odrazu 1,06 / 1,80 m. */
export const BASKETBALL_BALL_RESTITUTION = Math.sqrt(1.06 / 1.8);
export const BASKETBALL_RIM_HEIGHT = 3.05;
export const BASKETBALL_RIM_CENTER_RADIUS = 0.235;
export const BASKETBALL_RIM_TUBE_RADIUS = 0.009;
export const BASKETBALL_RIM_INNER_RADIUS = BASKETBALL_RIM_CENTER_RADIUS - BASKETBALL_RIM_TUBE_RADIUS;
export const BASKETBALL_BACKBOARD_WIDTH = 1.8;
export const BASKETBALL_BACKBOARD_HEIGHT = 1.05;
export const BASKETBALL_BACKBOARD_THICKNESS = 0.065;
export const BASKETBALL_BACKBOARD_Y = 3.425;
export const BASKETBALL_BACKBOARD_FROM_RIM = 0.38;
export const BASKETBALL_TARGET_SCORE = 11;
const BASKETBALL_THREE_POINT_RADIUS = 6.75;
const BASKETBALL_THREE_POINT_CORNER_X = 6.6;
export const BASKETBALL_GRAVITY = 9.81;
/** Rapier nejdřív změní rychlost a pak polohu: každý krok 1/60 s ztratí proti parabole g·dt²/2.
 * Přídavek k počáteční svislé rychlosti to srovná, takže míč letí po kreslené dráze. */
export const BASKETBALL_STEP_LIFT = BASKETBALL_GRAVITY / 120;

export interface XZ { readonly x: number; readonly z: number }
export interface XYZ extends XZ { readonly y: number }
export interface CourtPoint extends XZ { readonly localX: number; readonly localZ: number }

/** Převod souřadnic města do lokálního rámce hřiště (+z = dlouhá osa). */
export function toCourt(pitch: PitchRec, x: number, z: number): CourtPoint {
  const dx = x - pitch.x, dz = z - pitch.z;
  const c = Math.cos(pitch.h), s = Math.sin(pitch.h);
  return { x, z, localX: dx * c - dz * s, localZ: dx * s + dz * c };
}

/** Převod lokálního bodu hřiště do souřadnic města. */
export function fromCourt(pitch: PitchRec, localX: number, localZ: number): XZ {
  const c = Math.cos(pitch.h), s = Math.sin(pitch.h);
  return { x: pitch.x + c * localX + s * localZ, z: pitch.z - s * localX + c * localZ };
}

/** Obdélníkový bezpečnostní okraj pro start, výběh a návrat míče. */
export function courtContains(pitch: PitchRec, x: number, z: number, margin = 0): boolean {
  if (![pitch.x, pitch.z, pitch.h, pitch.width, pitch.length, x, z, margin].every(Number.isFinite) || margin < 0) return false;
  const p = toCourt(pitch, x, z);
  return Math.abs(p.localX) <= pitch.width / 2 + margin && Math.abs(p.localZ) <= pitch.length / 2 + margin;
}

/** Vzdálenost k obdélníku hřiště; nula uvnitř čar. */
export function courtEdgeDistance(pitch: PitchRec, x: number, z: number): number {
  const p = toCourt(pitch, x, z);
  const dx = Math.max(0, Math.abs(p.localX) - pitch.width / 2);
  const dz = Math.max(0, Math.abs(p.localZ) - pitch.length / 2);
  return Math.hypot(dx, dz);
}

/** Lokální podélná poloha středu obroučky. `side` je konec hřiště −1 nebo +1. */
export function rimLocalZ(pitch: PitchRec, side: -1 | 1): number {
  return side * (pitch.length / 2 - 1.575 * pitch.length / 28);
}

/** Jeden bod uvnitř oblouku má jeden bod, zpoza trojkové čáry dva. */
export function shotPoints(pitch: PitchRec, shooterX: number, shooterZ: number, side: -1 | 1): 1 | 2 {
  const shooter = toCourt(pitch, shooterX, shooterZ);
  const dx = shooter.localX, dz = shooter.localZ - rimLocalZ(pitch, side);
  const sx = pitch.width / 15, sz = pitch.length / 28;
  const cornerX = BASKETBALL_THREE_POINT_CORNER_X * sx;
  if (Math.abs(dx) > cornerX) return 2;
  return Math.hypot(dx / sx, dz / sz) >= BASKETBALL_THREE_POINT_RADIUS ? 2 : 1;
}

/** Průsečík sestupujícího míče s rovinou středu obroučky uvnitř volného otvoru. */
export function basketCrossing(
  from: XYZ,
  to: XYZ,
  rim: XYZ,
  ballRadius = BASKETBALL_BALL_RADIUS,
): number | null {
  if (![from.x, from.y, from.z, to.x, to.y, to.z, rim.x, rim.y, rim.z, ballRadius].every(Number.isFinite) || ballRadius <= 0) return null;
  if (!(from.y > rim.y && to.y <= rim.y) || from.y === to.y) return null;
  const f = (from.y - rim.y) / (from.y - to.y);
  const x = from.x + (to.x - from.x) * f;
  const z = from.z + (to.z - from.z) * f;
  const clear = BASKETBALL_RIM_INNER_RADIUS - ballRadius;
  return clear > 0 && Math.hypot(x - rim.x, z - rim.z) <= clear ? f : null;
}

/** délka síťky a nejvyšší rychlost pádu v ní */
export const BASKETBALL_NET_LENGTH = 0.42;
const NET_FALL = 2.8;
/** Rychlost míče po průletu obroučkou: síťka ho stáhne ke středu a přibrzdí. */
export function netVelocity(at: XYZ, velocity: XYZ, rim: XYZ): XYZ {
  const y = -Math.min(NET_FALL, Math.max(1, -velocity.y)), time = BASKETBALL_NET_LENGTH / -y;
  return { x: (rim.x - at.x) / time, y, z: (rim.z - at.z) / time };
}

/** Rychlost přímého hodu; sklon třetí osoby posouvá oblouk od plochého k vysokému. */
export function playerShotVelocity(yaw: number, cameraPitch: number, charge: number): XYZ {
  const power = Math.max(0, Math.min(1, charge));
  const elevation = Math.max(0.12, Math.min(1.12, 0.90 - cameraPitch));
  const speed = 6.8 + 3.9 * power;
  const horizontal = speed * Math.cos(elevation);
  return { x: Math.sin(yaw) * horizontal, y: Math.sin(elevation) * speed, z: Math.cos(yaw) * horizontal };
}

/** Plynulý cíl míče při driblinku, vztažený k zemi; skutečný míč zůstává dynamickým tělesem. */
export function dribbleMotion(phase: number, frequency: number, amplitude = 0.68): { height: number; vy: number } {
  const p = ((phase % 1) + 1) % 1;
  const wave = Math.sin(Math.PI * p);
  return {
    height: BASKETBALL_BALL_RADIUS + 0.025 + amplitude * wave * wave,
    vy: amplitude * Math.PI * Math.sin(Math.PI * 2 * p) * frequency,
  };
}

/** Místo míče v rukou v soustavě hráče (+x vlevo, y od země, +z dopředu): `lift` 0 = driblink u pravého boku, 1 = nad hlavou před střelou. */
export function heldBall(phase: number, frequency: number, lift: number): { x: number; y: number; z: number; vy: number } {
  const { height, vy } = dribbleMotion(phase, frequency), w = lift * lift * (3 - 2 * lift);
  return { x: -0.34 + 0.24 * w, y: height + (2 - height) * w, z: 0.38 - 0.08 * w, vy: lift > 0 ? 0 : vy };
}

/** Balistická rychlost pro AI: daný úhel a cíl, při tíži 9,81 m/s². */
export function ballisticVelocity(from: XYZ, to: XYZ, elevation = 0.82, gravity = BASKETBALL_GRAVITY): XYZ | null {
  const dx = to.x - from.x, dz = to.z - from.z;
  const range = Math.hypot(dx, dz), dy = to.y - from.y;
  const cos = Math.cos(elevation), tan = Math.tan(elevation);
  const denominator = 2 * cos * cos * (range * tan - dy);
  if (![from.x, from.y, from.z, to.x, to.y, to.z, elevation, gravity].every(Number.isFinite) ||
      range < 0.1 || !(elevation > 0 && elevation < Math.PI / 2) || gravity <= 0 || denominator <= 0) return null;
  const speed = Math.sqrt(gravity * range * range / denominator);
  if (!Number.isFinite(speed) || speed < 2 || speed > 16) return null;
  return { x: dx / range * speed * cos, y: speed * Math.sin(elevation), z: dz / range * speed * cos };
}

/** Odkud soupeř střílí: z dálky dojde na `far`, zpod koše vykročí do pole na `near`, jinak zůstane, kde je. */
export function shootingSpot(at: XZ, rim: XZ, centre: XZ, near: number, far: number): XZ {
  const away = Math.hypot(at.x - rim.x, at.z - rim.z);
  if (away >= near && away <= far) return { x: at.x, z: at.z };
  const from = away > far ? at : centre, reach = away > far ? far : near, length = Math.hypot(from.x - rim.x, from.z - rim.z) || 1;
  return { x: rim.x + (from.x - rim.x) / length * reach, z: rim.z + (from.z - rim.z) / length * reach };
}

/** Náměr střely, při kterém míč padá na obroučku aspoň pod 45°. Plošší střela zblízka otvorem neprojde. */
export function shotElevation(from: XYZ, to: XYZ): number {
  const range = Math.max(0.1, Math.hypot(to.x - from.x, to.z - from.z));
  return Math.min(1.3, Math.atan(1 + 2 * Math.max(0, to.y - from.y) / range));
}
