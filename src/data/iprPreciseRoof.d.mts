import type { IprFace, decodeIprTile } from './ipr3dCodec.mjs';

export const PRECISE_MAGIC: number;
export const PRECISE_VERSION: number;
export const PRECISE_XZ: number;
export const preciseSlots: readonly { tx: number; tz: number; slot: number; vertices: number; triangles: number }[];
export function decodePreciseTile(data: DataView, tx: number, tz: number,
  readBase: typeof decodeIprTile, limit: number): Map<number, IprFace[]>;
