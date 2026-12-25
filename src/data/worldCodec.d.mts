// Typy pro sdílený kodek worldCodec.mjs (pipeline i runtime).
import type { TileData, BaseData, LodData, OverviewData, TerrainData } from './types';

export const TILE_SIZE: number;
export const FORMAT_VERSION: number;
export const TERRAIN_PACKED_VERSION: number;
export const WORLD_PACKED_VERSION: number;
export const MAGIC: { tile: number; base: number; lod: number; overview: number; terrain: number };
export const AREA_KINDS: string[];
export const FURN_KINDS: string[];
export const ROAD_FLAGS: { bridge: number; tunnel: number; tram: number; bp: number; arc: number };
export function tileKey(tx: number, tz: number): string;
export function tileOf(x: number, z: number): [number, number];
export function tileFile(tx: number, tz: number): string;

type Buf = ArrayBuffer | Uint8Array;
export function decodeTile(buf: Buf): TileData;
export function decodeBase(buf: Buf): BaseData;
export function decodeLod(buf: Buf): LodData;
export function decodeOverview(buf: Buf): OverviewData;
export function decodeTerrain(buf: Buf): TerrainData;
export function packTerrain(buf: Buf): Uint8Array<ArrayBuffer>;
export function unpackTerrainSync(buf: Buf): Uint8Array<ArrayBuffer>;
export function unpackTerrain(buf: Buf): Promise<Uint8Array<ArrayBuffer>>;
export function packWorld(buf: Buf): Uint8Array<ArrayBuffer>;
export function unpackWorldSync(buf: Buf): Uint8Array<ArrayBuffer>;
export function unpackWorld(buf: Buf): Promise<Uint8Array<ArrayBuffer>>;

/** vstupy kodéru: stejné struktury, souřadnice mohou být number[] */
type Loose<T> = { [K in keyof T]: T[K] extends Float32Array ? ArrayLike<number> : T[K] extends Float32Array | undefined ? ArrayLike<number> | undefined : T[K] extends Float32Array[] | undefined ? ArrayLike<number>[] | undefined : T[K] extends (infer U)[] ? Loose<U>[] : T[K] };
export function encodeTile(t: Loose<TileData>, opts?: { compress?: boolean }): Uint8Array;
export function encodeBase(b: Loose<BaseData>, opts?: { compress?: boolean }): Uint8Array;
export function encodeLod(l: Loose<LodData>, opts?: { compress?: boolean }): Uint8Array;
export function encodeOverview(o: Loose<OverviewData>, opts?: { compress?: boolean }): Uint8Array;
export function encodeTerrain(t: { x0: number; z0: number; cell: number; nx: number; nz: number; waterLevelAsl: number; heights: ArrayLike<number> }, opts?: { compress?: boolean }): Uint8Array;
