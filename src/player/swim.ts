import { swimFatigueFactor } from './skills';

// Sezónní aproximace pro hru, nikoli živé měření (viz docs/PLAVANI.md).
export const riverTemperature = (month: number) => 12 - 7 * Math.cos((month - 1) * Math.PI / 6);
export const swimDrain = (month: number, fitness = 0) => (0.006 + (19 - riverTemperature(month)) * 0.0016) * swimFatigueFactor(fitness);
export const floatDepth = 1.15;
/** In-game Vltava current estimate: swimmers and small rowing craft share 0.4 m/s. */
export const RIVER_CURRENT_SPEED = 0.4;
/** Minimální tempo plavce proti proudu; jinak by slabého plavce proud přitlačil k nepřístupnému břehu. */
export const MIN_SWIM_SPEED = RIVER_CURRENT_SPEED + 0.12;

/** Přesný krok kriticky tlumeného vztlaku: rychlost dopadu určí ponor, dno jej omezí. Nulový nebo záporný dt stav nemění. */
export function buoyancy(y: number, vy: number, level: number, floor: number, dt: number) {
  const step = Math.max(0, dt);
  if (!(step > 0)) return { y, vy };
  const offset = y - (level - floatDepth), k = 2.8;
  const b = vy + k * offset, decay = Math.exp(-k * step);
  const next = level - floatDepth + (offset + b * step) * decay;
  return next <= floor ? { y: floor, vy: 0 } : { y: next, vy: (vy - k * b * step) * decay };
}

export function reachableBank(feet: number, level: number, bank: number) {
  return feet >= level - floatDepth - 0.2 && bank <= level + 1.3;
}
