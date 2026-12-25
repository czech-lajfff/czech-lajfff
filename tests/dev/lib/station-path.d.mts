export interface CarBox { x: number; z: number; h: number; length: number; width: number }
export interface PathPoint { x: number; z: number; h: number }
export function gap(a: CarBox, b: CarBox): number;
export function turnRadius(spec: { readonly wheelbase: number; readonly maxSteerAngleRad: number }, speed?: number): number;
export function exitPath(truck: CarBox, cars: readonly CarBox[], walls: readonly (readonly number[])[], roads: readonly (readonly number[])[],
  options: { radius: number; margin?: number }): PathPoint[] | null;
