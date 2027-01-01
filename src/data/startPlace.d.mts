// Typy pro startPlace.mjs (sdílí ho simulace i testy).
export const SPAWN: { lat: number; lon: number; heading: number; pitch: number };
export function startHeading(width: number, height: number): number;
export function startPitch(width: number, height: number): number;
export interface LibraryPlace {
  id: string;
  x: number;
  z: number;
  heading: number;
  pitch: number;
}
export function libraryPlace(params: URLSearchParams): LibraryPlace | undefined;
