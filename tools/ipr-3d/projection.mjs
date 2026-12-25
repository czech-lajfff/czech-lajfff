import { wgsToKrovak } from '../fetch-dem.mjs';
import { ORIGIN, toLatLon, toLocal } from '../lib/proj.mjs';

const step = 0.001;
const e0 = wgsToKrovak(ORIGIN.lat, ORIGIN.lon);
const dLat = wgsToKrovak(ORIGIN.lat + step, ORIGIN.lon).map((v, i) => (v - e0[i]) / step);
const dLon = wgsToKrovak(ORIGIN.lat, ORIGIN.lon + step).map((v, i) => (v - e0[i]) / step);
const det = dLat[0] * dLon[1] - dLat[1] * dLon[0];

// Inverze stejné české sedmiprvkové transformace, kterou používá převod DMR.
// Lokální inverzní Jacobián je počáteční aproximace. Zbytek kontrolujeme v metrech S-JTSK.
export function krovakToWgs(east, north) {
  if (!Number.isFinite(east) || !Number.isFinite(north) || Math.hypot(east - e0[0], north - e0[1]) > 25_000) {
    throw new Error('Bod EPSG:5514 je mimo pražský výřez převodníku.');
  }
  let { lat, lon } = ORIGIN;
  for (let i = 0; i < 10; i++) {
    const [e, n] = wgsToKrovak(lat, lon), de = east - e, dn = north - n;
    if (Math.hypot(de, dn) < 0.001) return [lat, lon];
    lat += (de * dLon[1] - dn * dLon[0]) / det;
    lon += (dn * dLat[0] - de * dLat[1]) / det;
  }
  throw new Error('Převod EPSG:5514 do WGS84 nekonverguje.');
}

export function iprToLocal([east, north, bpv], waterLevelAsl) {
  if (!Number.isFinite(bpv) || bpv < 100 || bpv > 600 || !Number.isFinite(waterLevelAsl)) {
    throw new Error('Neplatná kóta Bpv nebo datum terénu.');
  }
  const [x, z] = toLocal(...krovakToWgs(east, north));
  return [x, bpv - waterLevelAsl, z];
}

export function krovakBounds([minX, minZ, maxX, maxZ]) {
  const points = [minX, maxX].flatMap(x => [minZ, maxZ].map(z => wgsToKrovak(...toLatLon(x, z))));
  return [
    Math.min(...points.map(p => p[0])) - 1, Math.min(...points.map(p => p[1])) - 1,
    Math.max(...points.map(p => p[0])) + 1, Math.max(...points.map(p => p[1])) + 1,
  ];
}
