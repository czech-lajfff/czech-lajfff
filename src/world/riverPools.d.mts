// Typy pro sdílenou logiku úseků řeky riverPools.mjs (pipeline i runtime).
import type { SparseRaster } from './sparseRaster.mjs';
import type { RiverData } from './river';

type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };
type Ring = ArrayLike<number>;
/** river.json: podklad z OSM (ODbL) */
export interface RiverFile { note?: string; bbox: Rect; cell: number; pools: { id: string; name: string; seeds: [number, number][] }[]; cuts: RiverData['cuts'] }
/** river-levels.json: výšky z DMR 5G (CC BY 4.0) */
export interface RiverLevels { note?: string; datum: number; pools: { id: string; level: number; asl: number; dem: number | null }[] }
export function joinRiver(river: RiverFile, levels: RiverLevels): RiverData | null;
export function splitRiver(data: RiverData): { river: RiverFile; levels: RiverLevels };
export const RIVER_CELL: number;
export function rasterRings(rings: Ring[], bbox: Rect, cell: number, nx: number, nz: number, fn: (i: number) => void): void;
export function gridSize(bbox: Rect, cell: number): { nx: number; nz: number };
export function waterRaster(bbox: Rect, cell: number, areas: { p: Ring; holes?: Ring[] }[]): SparseRaster;
export function rasterWater(bbox: Rect, cell: number, areas: { p: Ring; holes?: Ring[] }[]): Uint8Array;
export function extendLine(p: ArrayLike<number>, ext: number): number[];
export function rasterLine(p: ArrayLike<number>, bbox: Rect, cell: number, nx: number, nz: number, fn: (i: number) => void): void;
export function labelRaster(
  mask: SparseRaster, bbox: Rect, cell: number,
  cuts: { p: ArrayLike<number>; ext?: number }[],
  seeds: { x: number; z: number; pool: number }[],
): { grid: SparseRaster; nx: number; nz: number; leaks: { a: number; b: number; x: number; z: number }[]; missing: number[] };
export function labelPools(
  mask: Uint8Array, bbox: Rect, cell: number,
  cuts: { p: ArrayLike<number>; ext?: number }[],
  seeds: { x: number; z: number; pool: number }[],
): { labels: Uint8Array; nx: number; nz: number; leaks: { a: number; b: number; x: number; z: number }[]; missing: number[] };
