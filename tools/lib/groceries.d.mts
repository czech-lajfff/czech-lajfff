import type { GroceriesData } from '../../src/data/groceries';

export const GROCERY_KINDS: readonly string[];
export function cleanHours(value: string | undefined): string | null;
type Point = { lat: number; lon: number };
export function exemptAreas(
  elements: readonly { tags?: Record<string, string | undefined>; geometry?: readonly Point[]; members?: readonly { role?: string; geometry?: readonly Point[] }[] }[],
  toLocal: (lat: number, lon: number) => [number, number],
): number[][];
export function buildGroceries(
  elements: readonly { id: number; tags?: Record<string, string | undefined> }[],
  pois: readonly { id: number; k: string; x: number; z: number }[],
  buildings: readonly { id: number; p: readonly number[] }[],
  snapshot: string, isCanopy?: (building: never) => boolean, exempt?: readonly (readonly number[])[],
): { data: GroceriesData; source: number; dropped: number[] };
