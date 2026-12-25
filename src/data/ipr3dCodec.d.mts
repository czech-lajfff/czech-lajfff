export type RoofPoint = [number, number, number];
export interface IprFace { kind: 1 | 2 | 3; points: [RoofPoint, RoofPoint, RoofPoint] }

export const IPR3_MAGIC: number;
export const IPR3_VERSION: number;
export const IPR3_QUANTIZATION: number;
export const IPR3_MAX_OBJECTS: number;
export const IPR_BORDER_MAGIC: number;
export const IPR_MAX_FRAGMENTS: number;

export function decodeIprTile(bytes: ArrayBuffer, tx: number, tz: number): Map<number, IprFace[]>;
export function bindIprBuildingTile(faces: ReadonlyMap<number, IprFace[]>, approved: ReadonlyMap<number, number>,
  links: unknown): Map<number, IprFace[]> | null;
