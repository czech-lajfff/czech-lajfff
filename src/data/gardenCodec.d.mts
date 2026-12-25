export interface GardenRec {
  /** garden = zahrada podle katastru, yard = dvorek nebo předzahrádka na parcele rodinného domu (dům leží uvnitř; `yard_lawn` a `yard_paved` podle ortofota), green = zeleň bez plotu, court = dlážděný dvůr */
  k: 'garden' | 'yard' | 'green' | 'court' | 'yard_lawn' | 'yard_paved';
  /** 0–255: vzhled zahrady, ve všech dlaždicích stejný */
  seed: number;
  p: Float32Array;
  holes: Float32Array[];
  /** druh každé hrany (index do GARDEN_EDGES) pro obrys a potom díry; hrana i vede od vrcholu i k dalšímu */
  edges: Uint8Array[];
}
export const GARDEN_KINDS: readonly ['garden', 'yard', 'green', 'court', 'yard_lawn', 'yard_paved'];
export const GARDEN_EDGES: readonly ['cut', 'house', 'street', 'neighbour', 'neighbour_shared', 'other'];
export const EDGE: Record<'cut' | 'house' | 'street' | 'neighbour' | 'neighbour_shared' | 'other', number>;
export function gardenFile(tx: number, tz: number): string;
export function encodeGardens(gardens: { kind: number; seed: number; rings: number[][]; edges: number[][] }[]): Uint8Array;
export function decodeGardens(buf: ArrayBuffer | Uint8Array, tx: number, tz: number, size?: number): Promise<GardenRec[]>;

/** zahrada v přehledu celé mapy: barva (`gardenTint`) a zjednodušený obrys v herních metrech */
export interface GardenShape { tint: number; p: Float32Array }
export const GARDEN_OVERVIEW: 'overview.bin';
export const GARDEN_LAWNS: 6;
export const GARDEN_GREEN: 7;
export const GARDEN_PAVED: 8;
export function gardenChance(seed: number, salt: number): number;
export function gardenTint(kind: GardenRec['k'], seed: number): number;
export function encodeGardenOverview(list: { tint: number; p: ArrayLike<number> }[]): Uint8Array;
export function decodeGardenOverview(buf: ArrayBuffer | Uint8Array): Promise<GardenShape[]>;
