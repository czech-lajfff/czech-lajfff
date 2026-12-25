// Čistá pravidla inventury T06 (oddíl p3-06, dlaždice 5/2).
// Přínos/cena a limity vycházejí z rozhodnutí vlastníka z 17. 12. 2026, varianta B.
export const T06_TILES = Object.freeze([[5, 2]]);
export const T06_FIRST_SLOT = 7000 + (6 - 1) * 128;
export const T06_LIMITS = Object.freeze({
  objects: 128, fragments: 8, binGzip: 16 * 1024, partGzip: 48 * 1024, trianglesPerLod: 2000,
});

export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  if (!Array.isArray(tile) || tile[0] !== 5 || tile[1] !== 2) {
    throw new Error(`Dlaždice ${tile?.join('/') ?? '?'} nepatří oddílu p3-06.`);
  }
  return ['55-2', '56-2'];
}

const tileKey = tile => `${tile[0]}/${tile[1]}`;

export function envelopeCenter(points) {
  if (!points || points.length < 6 || points.length % 2) throw new Error('Neplatný půdorys OSM.');
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  return [(minX + maxX) / 2, (minZ + maxZ) / 2];
}

function pointInRing([x, z], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i];
    const cross = (x - ax) * (bz - az) - (z - az) * (bx - ax);
    if (Math.abs(cross) <= 1e-10 * Math.max(1, Math.abs(bx - ax), Math.abs(bz - az)) &&
        x >= Math.min(ax, bx) - 1e-10 && x <= Math.max(ax, bx) + 1e-10 &&
        z >= Math.min(az, bz) - 1e-10 && z <= Math.max(az, bz) + 1e-10) return true;
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

export function pointInDistrict(point, geometry) {
  const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
    : geometry?.type === 'MultiPolygon' ? geometry.coordinates : null;
  if (!polygons) throw new Error('Hranice MČ není Polygon ani MultiPolygon.');
  return polygons.some(rings => rings.length > 0 && pointInRing(point, rings[0]) &&
    !rings.slice(1).some(hole => pointInRing(point, hole)));
}

export function assignSlots(entries, tiles = T06_TILES, firstSlot = T06_FIRST_SLOT) {
  const order = new Map(tiles.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) if (!order.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-06.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: firstSlot + i }));
}

export function benefitPerCost({ areaM2, gzipBytes, maxLodTriangles }) {
  for (const [key, value] of Object.entries({ areaM2, gzipBytes, maxLodTriangles })) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Neplatná cena/přínos ${key}.`);
  }
  const cost = Math.max(gzipBytes / T06_LIMITS.binGzip, maxLodTriangles / T06_LIMITS.trianglesPerLod,
    1 / T06_LIMITS.objects);
  return areaM2 / cost;
}

export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), lod0 = new Map(), lod1 = new Map(), fragments = new Map();
  const ranked = [...eligible].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
  for (const entry of ranked) {
    const key = tileKey(entry.tile);
    if (selected.length >= T06_LIMITS.objects) { blocked.set(entry.key, 'limit 128 objektů oddílu'); continue; }
    const next0 = (lod0.get(key) ?? 0) + Math.max(0, entry.lod0Triangles);
    const next1 = (lod1.get(key) ?? 0) + Math.max(0, entry.lod1Triangles);
    if (Math.max(next0, next1) > T06_LIMITS.trianglesPerLod) {
      blocked.set(entry.key, `limit max(ΔLOD0, ΔLOD1) ≤ 2 000 tris dlaždice ${key} (odhady ${next0}/${next1})`);
      continue;
    }
    const nextFragments = (fragments.get(key) ?? 0) + (entry.fragments ?? 0);
    if (nextFragments > T06_LIMITS.fragments) {
      blocked.set(entry.key, `limit 8 úlomků dlaždice ${key} (odhad ${nextFragments})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); } catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > T06_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit 8 úlomků dlaždice ${overFragments[0]} (měřeno ${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > T06_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > T06_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    lod0.set(key, next0); lod1.set(key, next1); fragments.set(key, nextFragments);
  }
  return { selected: assignSlots(selected), blocked,
    triangles: new Map([...lod0.keys()].map(key => [key, { lod0: lod0.get(key), lod1: lod1.get(key) }])),
    fragments };
}
