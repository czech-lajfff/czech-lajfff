// Kdy pneumatika nechá na vozovce stopu a jak tmavou (čistá logika, bez three.js).
import type { RoadSurface } from './roadPhysics';

/** brzdné stopy na čtyřech kolech vznikají od této rychlosti (m/s, asi 40 km/h), ruční brzda už od kroku */
const BRAKE_FROM = 11, HANDBRAKE_FROM = 2.5;
/** prokluz (podíl) a úhel směrové úchylky (rad) vlastní fyziky kol, od kterých se guma otírá */
const SLIP_FROM = 0.3, ANGLE_FROM = 0.22;

/** jak dobře je guma na povrchu vidět 0–1; na mokru a na sněhu stopy nevznikají */
export function markSurface(surface: RoadSurface, wet: number, snowCover: number): number {
  if (wet > 0.25 || snowCover > 0.08 || surface === 'unpaved') return 0;
  return surface === 'sett' || surface === 'paving' ? 0.55 : 1;
}

/** dnešní jízda: ruční brzda smýká zadními koly, prudké brzdění z rychlosti slabě všemi */
export function arcadeMark(speed: number, pedal: number, handbrake: boolean, front: boolean): number {
  if (handbrake && Math.abs(speed) > HANDBRAKE_FROM) return front ? 0 : 1;
  return pedal * speed < 0 && Math.abs(speed) > BRAKE_FROM ? 0.45 : 0;
}

/** vlastní fyzika kol (`?carphys=1`): podle prokluzu a smyku každého kola zvlášť */
export function wheelMark(contact: boolean, slip: number, angle: number, speed: number): number {
  if (!contact || Math.abs(speed) < HANDBRAKE_FROM) return 0;
  const over = Math.max((Math.abs(slip) - SLIP_FROM) / SLIP_FROM, (Math.abs(angle) - ANGLE_FROM) / ANGLE_FROM);
  return Math.min(1, Math.max(0, over));
}
