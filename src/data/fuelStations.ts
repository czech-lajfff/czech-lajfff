export interface FuelStationRec {
  x: number;
  z: number;
  yaw: number;
  p: number[];
  holes?: number[][];
  /** Identita výchozího OSM přístřešku a existující prodejny (je-li známá). */
  roof: number;
  shop?: number;
  clearance: number;
  solids: { kind: string; x: number; z: number }[];
}
