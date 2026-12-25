import { caffeineForDrink } from './caffeine';

// Jednotkou času je skutečná hodina, nikoli krok simulace nebo hodina na herním ciferníku.
export type Effort = 'awake' | 'walk' | 'run' | 'swim' | 'bike' | 'sleep' | 'nap' | 'off';
export interface Energy { level: number; at: number; rest: 'awake' | 'sleep' | 'off' }
const hourly: Record<Effort, number> = { awake: -100/16, walk: -10, run: -25, swim: -25, bike: -15, sleep: 100/8, nap: 100/16, off: 0 };
/** Spánek mimo postel (lavička, nouzový nocleh) obnovuje energii poloviční rychlostí a nejvýš sem. */
export const NAP_CEILING = 75;
const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function readEnergy(value?: unknown): Energy {
  const s = value as Partial<Energy> | null;
  return {
    level: typeof s?.level === 'number' && Number.isFinite(s.level) ? clamp(s.level) : 100,
    at: typeof s?.at === 'number' && Number.isFinite(s.at) && s.at > 0 ? s.at : 0,
    rest: s?.rest === 'sleep' || s?.rest === 'off' ? s.rest : 'awake',
  };
}

const elapsedHours = (s: Energy, now: number) => s.at > 0 ? Math.max(0, now - s.at) / 3600000 : 0;

export function advanceEnergy(s: Energy, now: number, effort: Effort): Energy {
  const hours = elapsedHours(s, now);
  if (effort === 'nap') return { level: Math.max(s.level, Math.min(NAP_CEILING, s.level + hours * hourly.nap)), at: now, rest: 'awake' };
  return { level: clamp(s.level + hours * hourly[effort]), at: now,
    rest: effort === 'sleep' || effort === 'off' ? effort : 'awake' };
}

export function resumeEnergy(s: Energy, now: number): Energy {
  // Nouzový nocleh pomůže polovičním tempem do 75 %; odpočatější postavu neunaví.
  const level = advanceEnergy(s, now, s.rest === 'awake' ? 'nap' : s.rest).level;
  return { level, at: now, rest: 'awake' };
}

export function movementEffort(foot: boolean, swimming: boolean, speed: number, pedalling: boolean): Effort {
  if (speed < 0.2) return 'awake';
  if (!foot) return pedalling ? 'bike' : 'awake';
  return swimming ? 'swim' : speed > 3 ? 'run' : 'walk';
}

const food = new Set(['item.svickova', 'item.friedCheese', 'item.utopenec', 'item.medovnik', 'item.vetrnik',
  'item.sausage', 'item.cheeseBun', 'item.trdelnik', 'item.rollCheese',
  'market.item.apples', 'market.item.pears', 'market.item.strawberries', 'market.item.cherries', 'market.item.apricots',
  'market.item.plums', 'market.item.grapes', 'market.item.bread', 'market.item.kolac', 'market.item.goatCheese', 'market.item.farmCheese']);
const softDrinks = new Set(['item.nonAlcBeer', 'item.espresso', 'item.cappuccino', 'item.lemonade', 'item.water', 'item.coffee']);
export function afterPurchase(level: number, key: string, realLifeMode = false): number {
  const drinkEnergy = realLifeMode && caffeineForDrink(key) !== undefined ? 0 : softDrinks.has(key) ? 1 : 0;
  return clamp(level + (food.has(key) ? 5 : drinkEnergy));
}

export const tired = (level: number) => level < 25;
export const sprintSpeed = (level: number) => tired(level) ? 4.2 : 6.2;

/** Dodatečná námaha proti stání na místě; běžný výdej už započetl tickEnergy. */
export const exerciseEnergy = (level: number, seconds: number, fitness: number) =>
  clamp(level + seconds * (hourly.run - hourly.awake) / (3600 * (1 + (fitness - 1) / 9)));
