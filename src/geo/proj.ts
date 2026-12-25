// Projekce WGS84 → lokální metry. Shodná s tools/lib/proj.mjs. Rozsah města určuje seznam dlaždic (WorldStream.has).
// x = východ, z = jih (sever = -z), y = výška nad hladinou Vltavy.
export const ORIGIN = { lat: 50.0875, lon: 14.4213 };
const phi = (ORIGIN.lat * Math.PI) / 180;
export const M_PER_DEG_LAT = 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
export const M_PER_DEG_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
export function toLocal(lat: number, lon: number): [number, number] {
  return [(lon - ORIGIN.lon) * M_PER_DEG_LON, -(lat - ORIGIN.lat) * M_PER_DEG_LAT];
}
export function toLatLon(x: number, z: number): [number, number] {
  return [ORIGIN.lat - z / M_PER_DEG_LAT, ORIGIN.lon + x / M_PER_DEG_LON];
}
