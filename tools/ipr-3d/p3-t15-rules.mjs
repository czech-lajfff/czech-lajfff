// Čistá pravidla inventury T15 (Praha 3, oddíl p3-15, dlaždice 9/-2).
// Limity trojúhelníků jsou vedené odděleně pro LOD0 a LOD1.

export const T15_TILES = Object.freeze([[9, -2]]);
export const T15_SECTION = 'p3-15';
export const T15_FIRST_SLOT = 7000 + (15 - 1) * 128;
export const T15_LOD1_MARGIN = 32;
export const T15_LIMITS = Object.freeze({
  slots: 128, tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, fragments: 8,
});

const tileKey = tile => `${tile[0]}/${tile[1]}`;

export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  if (tileKey(tile) !== '9/-2') throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p3-15.`);
  return ['55-1'];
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
  return Math.abs(cross) <= 1e-10 * scale && x >= Math.min(ax, bx) - 1e-10 &&
    x <= Math.max(ax, bx) + 1e-10 && z >= Math.min(az, bz) - 1e-10 && z <= Math.max(az, bz) + 1e-10;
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

export function benefitPerCost({ areaM2, gzipBytes, lod0Triangles, lod1Triangles }) {
  for (const [key, value] of Object.entries({ areaM2, gzipBytes, lod0Triangles, lod1Triangles })) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Neplatná cena/přínos ${key}.`);
  }
  const maxStateTriangles = Math.max(lod0Triangles, lod1Triangles);
  const normalizedCost = Math.max(gzipBytes / T15_LIMITS.binGzip,
    maxStateTriangles / T15_LIMITS.tileTriangles, 1 / T15_LIMITS.slots);
  return areaM2 / normalizedCost;
}

function rankByBenefit(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

export function assignSlots(entries) {
  const order = new Map(T15_TILES.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) if (!order.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-15.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: T15_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limit tris je maximum součtu každého stavu LOD zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), triangles = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const key = tileKey(entry.tile);
    if (selected.length >= T15_LIMITS.slots) {
      blocked.set(entry.key, `limit ${T15_LIMITS.slots} slotů oddílu`); continue;
    }
    const prior = triangles.get(key) ?? { lod0: 0, lod1: 0 };
    const lod0 = prior.lod0 + entry.lod0Triangles, lod1 = prior.lod1 + entry.lod1Triangles;
    if (lod0 > T15_LIMITS.tileTriangles || lod1 > T15_LIMITS.tileTriangles - T15_LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${T15_LIMITS.tileTriangles} tris dlaždice ${key} (LOD0 ${lod0}, LOD1 ${lod1}; rezerva ${T15_LOD1_MARGIN} tris na sloučení bloku)`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); } catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > T15_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${T15_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > T15_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B gzip)`); continue; }
    if (size.partGzip > T15_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B gzip)`); continue;
    }
    selected.push(entry);
    triangles.set(key, { lod0, lod1 });
  }
  return { selected: assignSlots(selected), blocked, triangles };
}
