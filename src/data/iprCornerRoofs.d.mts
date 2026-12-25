import type { IprFace } from './ipr3dCodec.mjs';

export const CORNER_VERSION: number;
export const CORNER_XZ: number;
type Tile = Map<number, IprFace[]>;
export function decodeCornerTile(data: DataView, tx: number, tz: number,
  decodeLegacy: (bytes: ArrayBuffer, tx: number, tz: number) => Tile,
  maxObjects: number, maxFragments: number): Tile;
