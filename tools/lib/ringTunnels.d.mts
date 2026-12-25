type Point = { lat: number; lon: number };
type BBox = { south: number; west: number; north: number; east: number };
type OsmElement = { type: string; id: number; tags?: Record<string, string>; nodes?: number[]; geometry?: Point[] };
type ThroughBore = { ways: number[]; ends: number[] };

export const ringBores: number[][];
export const blankaBores: (ThroughBore & { levels: [number, number][] })[];
export function ringPortals(elements: OsmElement[]): Set<number>;
export function selectThroughBores<T extends ThroughBore>(elements: OsmElement[], specs: T[], bbox: BBox): {
  bores: T[];
  elements: OsmElement[];
  portals: Set<number>;
};
