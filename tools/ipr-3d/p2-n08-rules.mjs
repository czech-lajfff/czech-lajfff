// Rozsah a cenové pořadí inventury N08. Bez závislosti na Vite nebo datech světa.

export const TILE = [1, 4];
export const SECTION = 'p2-08';
export const SLOT_START = 5_000 + (8 - 1) * 128;
export const MAX_OBJECTS = 128;
export const MAX_TILE_GZIP = 16 * 1024;
export const MAX_SECTION_GZIP = 48 * 1024;
export const MAX_CAMERA_TRIANGLES = 2_000;

const EPS = 1e-10;

export function slotForIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_OBJECTS) {
    throw new Error('Index slotu musí být v rozsahu 0–127.');
  }
  return SLOT_START + index;
}

export function envelopeCenter(points) {
  if (!points || points.length < 6 || points.length % 2) throw new Error('Neplatný půdorys OSM.');
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], z = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Neplatný bod půdorysu OSM.');
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  return [(minX + maxX) / 2, (minZ + maxZ) / 2];
}

function onSegment([x, z], [ax, az], [bx, bz]) {
  const cross = (x - ax) * (bz - az) - (z - az) * (bx - ax);
  const scale = Math.max(1, Math.abs(bx - ax), Math.abs(bz - az));
  return Math.abs(cross) <= EPS * scale && x >= Math.min(ax, bx) - EPS && x <= Math.max(ax, bx) + EPS &&
    z >= Math.min(az, bz) - EPS && z <= Math.max(az, bz) + EPS;
}

export function pointInRing(point, ring) {
  if (!Array.isArray(ring) || ring.length < 4) throw new Error('Neplatný prstenec MČ.');
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if (onSegment(point, a, b)) return true;
    if ((a[1] > point[1]) !== (b[1] > point[1]) &&
        point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function pointInDistrict(point, geometry) {
  const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates : null;
  if (!polygons) throw new Error('Hranice MČ není Polygon ani MultiPolygon.');
  return polygons.some(rings => Array.isArray(rings) && rings.length > 0 && pointInRing(point, rings[0]) &&
    !rings.slice(1).some(hole => pointInRing(point, hole)));
}

/** Plocha náhradní střechy / největší podíl využité kapacity BIN, tris nebo slotů. */
export function benefitPerCost({ areaM2, gzipBytes, cameraTriangles }) {
  for (const [key, value] of Object.entries({ areaM2, gzipBytes, cameraTriangles })) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Neplatná cena/přínos ${key}.`);
  }
  const normalizedCost = Math.max(gzipBytes / MAX_TILE_GZIP,
    cameraTriangles / MAX_CAMERA_TRIANGLES, 1 / MAX_OBJECTS);
  return areaM2 / normalizedCost;
}

export function rankByBenefit(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost ||
    b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}
