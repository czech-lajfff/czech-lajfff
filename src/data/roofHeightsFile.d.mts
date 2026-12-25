export interface HeightsFile { format: number; version: string; count: number; asl: number[]; rise: (number | null)[] }
export interface HeightsLinksFile { format: number; version: string; count: number; ids: number[] }
export const HEIGHTS_FORMAT: number;
export function packIds(ids: number[]): number[];
export function joinRoofHeights(heights: unknown, links: unknown): Map<number, [asl: number, rise: number | null]>;
