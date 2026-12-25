// Sdílená projekce WGS84 → lokální metry (ENU). Musí být shodná se src/geo/proj.ts.
// Osa x = východ, osa z = jih (three.js: sever = -z), y = výška nad hladinou Vltavy.
export const ORIGIN = { lat: 50.0875, lon: 14.4213 }; // Staroměstské náměstí
export const BBOX = { south: 50.035, west: 14.340, north: 50.135, east: 14.505 };
const phi = (ORIGIN.lat * Math.PI) / 180;
export const M_PER_DEG_LAT = 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
export const M_PER_DEG_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
export const toLocal = (lat, lon) => [(lon - ORIGIN.lon) * M_PER_DEG_LON, -(lat - ORIGIN.lat) * M_PER_DEG_LAT];
export const toLatLon = (x, z) => [ORIGIN.lat - z / M_PER_DEG_LAT, ORIGIN.lon + x / M_PER_DEG_LON];
export const round1 = (v) => Math.round(v * 10) / 10;
