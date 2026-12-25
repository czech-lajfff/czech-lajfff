export interface Clearance { x: number; z: number; len: number; left: number; right: number }
export const CARRIAGE: Set<string>;
export const VERIFIED_WAYS: Set<number>;
export const WALK_W: Record<string, number>;
export const WALK_MIN_W: number;
export class BuildingEdges {
  constructor(buildings: Iterable<{ p: ArrayLike<number>; minH?: number; t?: string }>);
  addLine(p: ArrayLike<number>): void;
  add(ax: number, az: number, bx: number, bz: number): void;
  ray(x: number, z: number, dx: number, dz: number): number;
}
export function clearanceAlong(p: ArrayLike<number>, edges: BuildingEdges, step?: number): Clearance[];
export function leastWidth(lanes: number, oneway: boolean, cls: string): number;
export function footways(ways: Iterable<{ p: ArrayLike<number>; t: Record<string, string> }>): [BuildingEdges, BuildingEdges];
export function mappedWalks(p: ArrayLike<number>, w: number, paths: [BuildingEdges, BuildingEdges]): { left?: number; right?: number };
export function fitWidth(o: { w: number; cls: string; lanes: number; oneway: boolean; walkL?: unknown; walkR?: unknown; clear: Clearance[]; tracks?: Clearance[]; mapped?: { left?: number; right?: number } }): number;
export function crossingWidth(crossing: ArrayLike<number>, road: ArrayLike<number>): number | null;
