// Nezávislé na režimu hráče: tarif určuje cenu čisté a včasné služby, nikoli konečnou výplatu.
import type { Rating, Point } from './MissionRunner';
import { advanceCareer, type Career } from './career';
import type { SignalStop } from '../roads/signals';

export interface DrivingLoss {
  roughEvents: number;
  impacts: number;
  redLights: number;
  vehicleDamage: number;
  propertyDamage: number;
}
export const cleanDrive = (): DrivingLoss => ({ roughEvents: 0, impacts: 0, redLights: 0, vehicleDamage: 0, propertyDamage: 0 });

export function settleRating(tariff: Rating, loss: DrivingLoss): Rating {
  const damage = loss.vehicleDamage + loss.propertyDamage;
  const stars = Math.max(1, tariff.stars - Math.min(2, loss.roughEvents + loss.impacts) - loss.redLights - Number(damage > 0));
  // Odpracovaná mzda (protectedPay) je zaručená; škoda se odečte jen z odměny nad ni.
  const protectedPay = Math.max(0, Math.min(tariff.pay, tariff.protectedPay ?? 0));
  const pay = protectedPay + Math.max(0, Math.round(tariff.pay - protectedPay - damage));
  const tip = stars >= 4 && tariff.pay > 0 ? Math.round(tariff.tip * pay / tariff.pay * (stars < tariff.stars ? 0.5 : 1)) : 0;
  return { stars, pay, tip, ...(tariff.cancelled ? { cancelled: true } : {}) };
}

/** Průsečík dráhy se stopčárou v jejím příčném rozsahu, jen vpřed. */
export function crossedStop(a: Point, b: Point, stop: SignalStop): boolean {
  const dx = Math.sin(stop.h), dz = Math.cos(stop.h);
  const s = (a.x - stop.x) * dx + (a.z - stop.z) * dz;
  const end = (b.x - stop.x) * dx + (b.z - stop.z) * dz;
  if (s >= 0 || end < 0) return false;
  const t = -s / (end - s);
  const u = (a.x + t * (b.x - a.x) - stop.x) * dz - (a.z + t * (b.z - a.z) - stop.z) * dx;
  return u >= stop.u0 && u <= stop.u1;
}

/** Hystereze: jediná událost za souvislý prudký manévr (podélně i do strany). */
export function overloaded(previous: boolean, dt: number, dv: number, yaw: number, speed: number): boolean {
  return dt > 0 && Math.hypot(dv, 2 * speed * Math.sin(yaw / 2)) / dt >= (previous ? 5 : 8);
}

export const ratingKinds = ['taxi', 'courier', 'tram', 'izs', 'ambulance', 'police', 'fire', 'tactical', 'race', 'waste', 'inspector', 'bus', 'trolleybus', 'ferry'] as const;
/** služba hodnocená body 0–100 na zastávku (vynechaná má nulu); s vynechanou zastávkou nejvýš čtyři hvězdy */
export const scoreStars = (score: number, missed = 0): number => Math.max(1, Math.min(missed ? 4 : 5, Math.round(score / 20)));
export type RatingKind = typeof ratingKinds[number];
/** `stars` je součet hvězd za splněné i zrušené (`cancelled`) zakázky */
export interface RatingStats { completed: number; cancelled?: number; stars: number; pay: number; tips: number; career?: Career }
export type RatingBook = Partial<Record<RatingKind, RatingStats>>;
export function recordRating(book: RatingBook, kind: RatingKind, rating: Rating): void {
  const row = book[kind] ??= { completed: 0, stars: 0, pay: 0, tips: 0 };
  if (rating.cancelled) row.cancelled = (row.cancelled ?? 0) + 1;
  else row.completed++;
  // Odvolané pronásledování se eviduje, ale do povýšení patří jen vyřešené případy.
  if (kind !== 'police' || !rating.cancelled) row.career = advanceCareer(row.career, row.completed, rating);
  row.stars += rating.stars; row.pay += rating.pay; row.tips += rating.tip;
}

/** Herní odhad náhrady v Kč z rychlosti střetu; lehká překážka má nižší sazbu než druhé auto. */
export function addImpact(loss: DrivingLoss, speed: number, property: number): void {
  loss.impacts++;
  loss.vehicleDamage += Math.round(speed);
  loss.propertyDamage += Math.round(speed * property);
}
