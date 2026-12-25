// Typy pro kodek budov okolí (regionBuildingsCodec.mjs).
export const RB_MAGIC: number;
export const RB_VERSION: number;
export interface RegionBuildingIn { x: number; z: number; l: number; w: number; a: number; h: number; s: number }
export interface RegionBuildingsIn { tile: number; x0: number; z0: number; ntx: number; ntz: number; tiles: { tx: number; tz: number; b: RegionBuildingIn[] }[] }
export interface RegionBuildingsData {
  tile: number; x0: number; z0: number; ntx: number; ntz: number;
  tiles: { tx: number; tz: number; start: number; count: number }[];
  x: Float32Array; z: Float32Array; l: Float32Array; w: Float32Array; a: Float32Array; h: Float32Array; s: Uint8Array;
}
export function encodeSize(v: number): number;
export function decodeSize(c: number): number;
export function encodeRegionBuildings(data: RegionBuildingsIn): Uint8Array;
export function decodeRegionBuildings(buf: ArrayBuffer | Uint8Array): RegionBuildingsData;
