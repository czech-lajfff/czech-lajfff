// Registr prvků grafiky Ultra, které jde vypnout po jednom (docs/ULTRA.md). Čistá data a logika bez DOM a three.js.
// Nastavení ukládá jen vypnuté prvky (`Settings.ultraOff`): nový prvek je tak u každého s Ultra hned zapnutý.
import type { TKey } from '../i18n';

export type PartGroup = 'image' | 'light' | 'city' | 'nature' | 'life';
/** odhad ceny 0–3; přesné hodnoty změří benchmark na daném zařízení */
export interface PartCost { cpu: 0 | 1 | 2 | 3; gpu: 0 | 1 | 2 | 3; memory: 0 | 1 | 2 | 3 }
interface PartInfo { group: PartGroup; cost: PartCost; /** změna čeká na překlad shaderů nebo stažení dat */ slow?: true }

const cost = (cpu: PartCost['cpu'], gpu: PartCost['gpu'], memory: PartCost['memory']): PartCost => ({ cpu, gpu, memory });

export const ULTRA_PARTS = {
  antialias: { group: 'image', cost: cost(0, 2, 2) },
  ao: { group: 'image', cost: cost(0, 2, 1) },
  reflections: { group: 'image', cost: cost(0, 2, 1) },
  air: { group: 'image', cost: cost(0, 2, 0) },
  bloom: { group: 'image', cost: cost(0, 1, 1) },
  grade: { group: 'image', cost: cost(0, 0, 0) },
  fineShadows: { group: 'light', cost: cost(3, 2, 2), slow: true },
  facades: { group: 'city', cost: cost(1, 2, 2), slow: true },
  landmarks: { group: 'city', cost: cost(2, 2, 2), slow: true },
  ground: { group: 'city', cost: cost(0, 2, 2), slow: true },
  street: { group: 'city', cost: cost(2, 2, 2), slow: true },
  interiors: { group: 'city', cost: cost(1, 1, 1), slow: true },
  clouds: { group: 'nature', cost: cost(0, 2, 0) },
  water: { group: 'nature', cost: cost(1, 2, 1), slow: true },
  trees: { group: 'nature', cost: cost(1, 3, 2), slow: true },
  grass: { group: 'nature', cost: cost(1, 2, 1), slow: true },
  snow: { group: 'nature', cost: cost(1, 1, 1), slow: true },
  people: { group: 'life', cost: cost(3, 2, 2), slow: true },
  cars: { group: 'life', cost: cost(1, 2, 2), slow: true },
  transit: { group: 'life', cost: cost(1, 2, 3), slow: true },
} as const satisfies Record<string, PartInfo>;

export type UltraPart = keyof typeof ULTRA_PARTS;
export const PART_IDS = Object.keys(ULTRA_PARTS) as UltraPart[];
export const PART_GROUPS: readonly PartGroup[] = ['image', 'light', 'city', 'nature', 'life'];

export const partInfo = (id: UltraPart): PartInfo => ULTRA_PARTS[id];
export const partName = (id: UltraPart): TKey => `part.${id}`;
export const partNote = (id: UltraPart): TKey => `part.${id}.note`;
export const partsOf = (group: PartGroup): UltraPart[] => PART_IDS.filter((id) => ULTRA_PARTS[id].group === group);

/** náročnost pro nabídku: rozhoduje horší z procesoru a karty */
export type Demand = 1 | 2 | 3;
export const demandOf = (id: UltraPart): Demand => Math.max(1, ULTRA_PARTS[id].cost.cpu, ULTRA_PARTS[id].cost.gpu) as Demand;
/** odhad náročnosti ostatních voleb grafiky (nejdražší hodnota proti nejlevnější) */
export const OPTION_DEMAND = {
  shadows: 3, shadowMapSize: 2, shadowRange: 2, textureSharpness: 1, lampDetail: 1, roofDetail: 1, pixelRatio: 3,
  drawDistance: 3, treeDensity: 2, pedDensity: 3, trafficCars: 2, streetRange: 2, particles: 1,
} as const satisfies Record<string, Demand>;

/** kolik ms na snímek stojí prvek na tomto zařízení podle posledního benchmarku */
export type PartTimes = Partial<Record<UltraPart, number>>;
const COSTS_KEY = 'prague-life-benchmark';
export function saveCosts(storage: Pick<Storage, 'setItem'> | null, parts: PartTimes): void {
  if (!Object.keys(parts).length) return; // benchmark se k prvkům nedostal, starší hodnoty zůstanou
  try { storage?.setItem(COSTS_KEY, JSON.stringify({ parts })); } catch { /* plné nebo zakázané úložiště */ }
}
export function readCosts(storage: Pick<Storage, 'getItem'> | null): PartTimes {
  try {
    const parts = (JSON.parse(storage?.getItem(COSTS_KEY) ?? 'null') as { parts?: Record<string, unknown> } | null)?.parts ?? {};
    return Object.fromEntries(PART_IDS.filter((id) => typeof parts[id] === 'number' && parts[id] >= 0 && parts[id] < 1000).map((id) => [id, parts[id]]));
  } catch { return {}; }
}

/** nejdražší změřené prvky od nejdražšího: v nabídce jsou nahoře; zanedbatelné tam nepatří */
export const heaviest = (times: PartTimes, max = 5, from = 0.5): UltraPart[] =>
  PART_IDS.filter((id) => (times[id] ?? 0) >= from).sort((a, b) => times[b]! - times[a]!).slice(0, max);

/** z uloženého obsahu jen známé prvky, bez opakování a vždy ve stejném pořadí (porovnává se s předvolbou) */
export function readParts(raw: unknown): UltraPart[] {
  return Array.isArray(raw) ? PART_IDS.filter((id) => raw.includes(id)) : [];
}
export const sameParts = (a: readonly UltraPart[], b: readonly UltraPart[]): boolean => a.length === b.length && a.every((id) => b.includes(id));
/** seznam vypnutých prvků po přepnutí jednoho */
export const switchPart = (off: readonly UltraPart[], id: UltraPart, on: boolean): UltraPart[] => readParts(on ? off.filter((x) => x !== id) : [...off, id]);
