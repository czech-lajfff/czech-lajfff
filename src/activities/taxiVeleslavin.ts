import type { RoadGraph } from '../roads/RoadGraph';

// Parkoviště OSM 22635858, obslužná cesta 360383731. Mimo nástupiště a průběžné pruhy Evropské.
export const VELESLAVIN = { x: -5284, z: -965.6 };
type Day = { y: number; m: number; d: number };
type Point = { x: number; z: number };

// Linka 59 je mimo městský výřez GTFS. Zastávkový JŘ DPP 462/11 směr Letiště:
// https://jrportal.dpp.cz/DataFTP/JRPortalData/_59/20260829/59_(462_11)T.pdf
// https://jrportal.dpp.cz/DataFTP/JRPortalData/_59/20261223r/59_(462_11)T.pdf
// https://jrportal.dpp.cz/DataFTP/JRPortalData/_59/20270104/59_(462_11)T.pdf
const FIRST = (5 * 60 + 13) * 60;
const TRANSFER = 5 * 60; // rezerva na nástup rodiny, kufry a přechod k trolejbusu

export function catches59(day: Day, seconds: number, drive: number): boolean {
  if (!Number.isFinite(drive) || drive < 0 || seconds < 0 || seconds >= 86400) return false;
  const afterMidnight = seconds < FIRST;
  const date = new Date(Date.UTC(day.y, day.m - 1, day.d - Number(afterMidnight)));
  const last = date.getUTCFullYear() === 2026 && date.getUTCMonth() === 11
    ? date.getUTCDate() === 24 ? 12 : date.getUTCDate() === 31 ? 142 : 22
    : 22;
  return seconds + drive + TRANSFER <= (afterMidnight ? 0 : 86400) + last * 60;
}

/** Obě cesty musí být průjezdné. Cesta pro zákazníka ovlivní jen čas přestupu. */
export function veleslavinRide(graph: RoadGraph, car: Point, pickup: Point) {
  const ride = graph.routeXZ(pickup.x, pickup.z, VELESLAVIN.x, VELESLAVIN.z, 'car', 30);
  if (!ride || ride.length < 400) return null;
  const approach = graph.routeXZ(car.x, car.z, pickup.x, pickup.z, 'car', 30);
  return approach && { metres: ride.length, drive: approach.time + ride.time };
}

/** Při vypršení odhadu mohl řidič už část cesty ujet. Při přijetí přepočítáme i odjezd opačným směrem. */
export function refresh59(day: Day, seconds: number, previous: number, accepting: boolean,
  recalculate: () => { drive: number } | null): number | null {
  if (!accepting && catches59(day, seconds, previous)) return previous;
  const ride = recalculate();
  return ride && catches59(day, seconds, ride.drive) ? ride.drive : null;
}
