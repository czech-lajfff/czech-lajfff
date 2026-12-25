// Čistá pravidla inventury proudu T17 (Praha 3, oddíl p3-17).
// Datový podklad IPR: CC BY 4.0; hranice MČ RÚIAN 500097.

export const T17_TILES = Object.freeze([[5, 0], [6, 0], [4, -1], [3, -1]]);
export const T17_SECTION = 'p3-17';
export const T17_FIRST_SLOT = 7000 + (17 - 1) * 128;
export const T17_LIMITS = Object.freeze({
  slots: 128,
  fragments: 8,
  tileTriangles: 2_000,
  binGzip: 16 * 1024,
  partGzip: 48 * 1024,
});

const SHEETS = new Map([
  ['5/0', ['55-1', '55-2', '56-1', '56-2']],
  ['6/0', ['55-1', '55-2', '56-1', '56-2']],
  ['4/-1', ['56-1']],
  ['3/-1', ['56-1']],
]);

const tileKey = tile => `${tile[0]}/${tile[1]}`;

/** Soutěžní okno dlaždice včetně 100 m lemu. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatná dlaždice nebo lem T17.');
  }
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu ${T17_SECTION}.`);
  return [...sheets];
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

const EPS = 1e-10;
function onSegment([x, z], [ax, az], [bx, bz]) {
  const cross = (x - ax) * (bz - az) - (z - az) * (bx - ax);
  const scale = Math.max(1, Math.abs(bx - ax), Math.abs(bz - az));
  return Math.abs(cross) <= EPS * scale && x >= Math.min(ax, bx) - EPS && x <= Math.max(ax, bx) + EPS &&
    z >= Math.min(az, bz) - EPS && z <= Math.max(az, bz) + EPS;
}

function pointInRing(point, ring) {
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

export function benefitPerCost({ areaM2, gzipBytes, cameraTriangles }) {
  for (const [key, value] of Object.entries({ areaM2, gzipBytes, cameraTriangles })) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Neplatná cena/přínos ${key}.`);
  }
  const normalizedCost = Math.max(gzipBytes / T17_LIMITS.binGzip,
    cameraTriangles / T17_LIMITS.tileTriangles, 1 / T17_LIMITS.slots);
  return areaM2 / normalizedCost;
}

export function assignSlots(entries) {
  return entries.map((entry, index) => ({ entry, index, tileOrder: tileOrderOf(entry.tile) }))
    .sort((a, b) => a.tileOrder - b.tileOrder || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: T17_FIRST_SLOT + index }));
}

function tileOrderOf(tile) {
  const index = T17_TILES.findIndex(candidate => candidate[0] === tile[0] && candidate[1] === tile[1]);
  if (index < 0) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu ${T17_SECTION}.`);
  return index;
}

/** Variantou B se řídí oddělené součty LOD0/LOD1, nikdy jejich součet. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  const tileOrder = new Map(T17_TILES.map((tile, i) => [tileKey(tile), i]));
  const sorted = [...eligible].sort((a, b) => b.benefitPerCost - a.benefitPerCost ||
    b.areaM2 - a.areaM2 || a.osmId - b.osmId);
  for (const entry of sorted) {
    const key = tileKey(entry.tile);
    if (!tileOrder.has(key)) throw new Error(`Dlaždice ${key} nepatří oddílu ${T17_SECTION}.`);
    if (selected.length >= T17_LIMITS.slots) {
      blocked.set(entry.key, `limit ${T17_LIMITS.slots} slotů oddílu`);
      continue;
    }
    const prior = levels.get(key) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: prior.lod0 + entry.lod0Triangles, lod1: prior.lod1 + entry.lod1Triangles };
    // 32 tris jsou bezpečnostní rezerva pro sloučení LOD1 bloku; pevný strop zůstává 2 000.
    if (next.lod0 > T17_LIMITS.tileTriangles || next.lod1 > T17_LIMITS.tileTriangles - 32) {
      blocked.set(entry.key, `limit +${T17_LIMITS.tileTriangles} tris dlaždice ${key} ` +
        `(odhad LOD0 ${next.lod0}, LOD1 ${next.lod1})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); } catch (error) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`);
      continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > T17_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${T17_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > T17_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > T17_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    levels.set(key, next);
  }
  const assigned = assignSlots(selected);
  const triangles = new Map([...levels].map(([key, sum]) => [key, {
    lod0: sum.lod0, lod1: sum.lod1, max: Math.max(sum.lod0, sum.lod1),
  }]));
  return { selected: assigned, blocked, triangles };
}
