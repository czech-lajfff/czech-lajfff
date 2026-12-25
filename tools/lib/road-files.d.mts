import type { RoadGraphData, RoadGraphInput } from '../../src/data/roadCodec.mjs';
export function levelsFile(file: string): string;
export function readRoads(file?: string): RoadGraphData;
export function writeRoads(file: string, graph: RoadGraphInput): Uint8Array;
