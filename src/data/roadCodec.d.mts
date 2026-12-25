// Typy pro kodek silničního grafu roadCodec.mjs (pipeline tools/build-roads.mjs i runtime src/roads/).

export const ROAD_MAGIC: number;
export const ROAD_VERSION: number;
export const ROAD_CLASSES: string[];
export const EDGE: { CAR_F: number; CAR_B: number; BIKE_F: number; BIKE_B: number; FOOT: number; SIG_B: number; SIG_A: number; BRIDGE: number };
export const NODE: { SIGNAL: number; CROSSING: number; STOP: number; GIVE_WAY: number; SIGNAL_CROSSING: number; UNMARKED: number; KERB: number };
export const WAY: { ONEWAY: number; SIDEWALK_L: number; SIDEWALK_R: number; TRAM: number; BRIDGE: number; ROUNDABOUT: number; UNMARKED: number; LIT: number; AI: number };
export const SURFACES: string[];

/** public/data/roads.bin po dekódování (souřadnice v lokálních metrech, viz src/geo/proj.ts) */
export interface TunnelSpan { tube: number; s0: number; s1: number; y0: number; y1: number; g0:number; g1:number }
export interface RoadGraphData {
  tunnels?: Map<number, TunnelSpan>;
  /** názvy ulic */
  names: string[];
  /** OSM cesty grafu (index = way v hraně) */
  ways: {
    /** OSM id (stejné jako RoadRec.id v dlaždicích) */
    id: Float64Array;
    /** index do ROAD_CLASSES */
    cls: Uint8Array;
    /** počet pruhů celkem (odhad, když chybí tag lanes) */
    lanes: Uint8Array;
    /** cílová rychlost provozní simulace v km/h */
    speed: Uint8Array;
    /** právní rychlostní limit v km/h; oddělený od rychlosti dopravní simulace */
    limit: Uint8Array;
    /** šířka vozovky / cesty v metrech */
    w: Float32Array;
    flags: Uint8Array;
    /** index do SURFACES */
    surf: Uint8Array;
    /** index do names, −1 = bez názvu */
    name: Int32Array;
  };
  nodes: { x: Float32Array; z: Float32Array; flags: Uint8Array };
  /** neorientované hrany s příznaky směrů (F = a → b) */
  edges: { a: Uint32Array; b: Uint32Array; way: Uint32Array; flags: Uint8Array; shapeStart: Uint32Array; len: Float32Array };
  /** mezilehlé body tvarů hran [x, z, …] (hrana i: shapeStart[i] až shapeStart[i + 1]) */
  shape: Float32Array;
}

export interface RoadGraphInput {
  names: string[];
  ways: { id: number; cls: number; lanes: number; speed: number; limit?: number; w: number; flags: number; surf: number; name: number }[];
  nodes: { x: number; z: number; flags: number }[];
  edges: { a: number; b: number; way: number; flags: number; shape: number[]; tunnel?: TunnelSpan }[];
}

export function encodeRoads(g: RoadGraphInput): Uint8Array;
/** `*-levels.json` vedle grafu: výšky tunelů z DMR 5G (CC BY 4.0) */
export interface RoadLevels { note?: string; tunnels: { tube: number; s0: number; y0: number; y1: number }[] }
export function roadLevels(g: RoadGraphInput | RoadGraphData): RoadLevels | null;
/** `levels` chybí = graf s tunely se odmítne; `null` = bez profilů tunelů */
export function decodeRoads(buf: ArrayBuffer | Uint8Array, levels?: RoadLevels | null): RoadGraphData;
