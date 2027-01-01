export interface HeightsFile { format: number; version: string; count: number; asl: number[]; rise: (number | null)[]; ridgeSlots?: number[] }
export interface HeightsLinksFile { format: number; version: string; count: number; ids: number[]; facadeRows?: [slot: number, rows: number][] }
export const HEIGHTS_FORMAT: number;
export function packIds(ids: number[]): number[];
export function joinRoofHeights(heights: unknown, links: unknown): Map<number, [asl: number, rise: number | null, colour?: undefined, keepRidge?: true, facadeRows?: number]>;
