// Typy pro sdílenou logiku posunu vlaku na kolej railOffset.mjs (pipeline i hra).
type Seg = ArrayLike<number>;
export const RAIL_OFFSET_DEFAULT: number;
export const RAIL_STEP: number;
export const RAIL_SEARCH: number;
export const RAIL_MAX_SLOPE: number;
export function railCandidates(x: number, z: number, tx: number, tz: number, segs: Iterable<Seg>, maxDist?: number): number[];
export function followRail(cands: number[][], prefer?: number, taken?: ((i: number, off: number) => boolean) | null, per?: number): (number | null)[];
export function smoothRailOffsets(raw: (number | null)[], length: number, step?: number, def?: number, per?: number): number[];
export function railOffsetKnots(shape: ArrayLike<number>, near: (x: number, z: number) => Iterable<Seg>, step?: number, prefer?: number, taken?: ((x: number, z: number, tx: number, tz: number) => boolean) | null, def?: number, per?: number): number[];
export function fitRailOffsets(shapes: ArrayLike<number>[], near: (x: number, z: number) => Iterable<Seg>): number[][];
export function railOffsetAt(knots: ArrayLike<number>, s: number): number;
