// Čistá pravidla výběru T02 (Praha 3, oddíl p3-02, dlaždice 3/0).
// Nezávislá implementace; neimportuje pravidla proudů Prahy 2.

export const T02_TILES = Object.freeze([[3, 0]]);
export const T02_FIRST_SLOT = 7000 + (2 - 1) * 128;
export const T02_LIMITS = Object.freeze({
  slots: 128,
  fragments: 8,
  tileTriangles: 2000,
  binGzip: 16 * 1024,
  partGzip: 48 * 1024,
});

const tileKey = tile => `${tile[0]}/${tile[1]}`;

/** Okno soutěže dlaždice 500 m s lemem 100 m. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isSafeInteger(tx) || !Number.isSafeInteger(tz) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatná dlaždice nebo lem.');
  }
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

/** Střed obálky půdorysu; rozsah pro určení MČ, nikoli těžiště polygonu. */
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

/** Plocha střechy / největší podíl ceny BIN, slotu či nejdražšího LOD. */
export function benefitPerCost({ areaM2, gzipBytes, cameraTriangles }) {
  for (const [key, value] of Object.entries({ areaM2, gzipBytes, cameraTriangles })) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Neplatná cena/přínos ${key}.`);
  }
  const normalizedCost = Math.max(gzipBytes / T02_LIMITS.binGzip, cameraTriangles / T02_LIMITS.tileTriangles,
    1 / T02_LIMITS.slots);
  return areaM2 / normalizedCost;
}

export function rankByBenefit(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

/** Přidělí souvislý blok 7128–7255 napříč dlaždicemi oddílu. */
export function assignSlots(entries, tiles = T02_TILES, firstSlot = T02_FIRST_SLOT) {
  const order = new Map(tiles.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) if (!order.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-02.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: firstSlot + i }));
}

/**
 * Hladový výběr přes všechny dlaždice oddílu. Rozpočet tris je pro LOD0 a
 * LOD1 samostatný: testuje se max(součet ΔLOD0, součet ΔLOD1), nikoli součet
 * těchto stavů. `measure` vrací přesné gzip velikosti celé zkušební dávky.
 */
export function selectAcrossTiles(eligible, measure, limits = T02_LIMITS, tiles = T02_TILES,
  firstSlot = T02_FIRST_SLOT) {
  const selected = [], blocked = new Map(), triangles = new Map(), fragments = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const key = tileKey(entry.tile);
    if (selected.length >= limits.slots) { blocked.set(entry.key, `limit ${limits.slots} slotů oddílu`); continue; }
    const previous = triangles.get(key) ?? { lod0: 0, lod1: 0 };
    const next = {
      lod0: previous.lod0 + Math.max(0, entry.deltaLod0),
      lod1: previous.lod1 + Math.max(0, entry.deltaLod1),
    };
    const maxDelta = Math.max(next.lod0, next.lod1);
    if (maxDelta > limits.tileTriangles) {
      blocked.set(entry.key, `limit +${limits.tileTriangles} tris dlaždice ${key} (LOD0 ${next.lod0}, LOD1 ${next.lod1})`);
      continue;
    }
    const nextFragments = (fragments.get(key) ?? 0) + (entry.fragments ?? 0);
    if (nextFragments > limits.fragments) {
      blocked.set(entry.key, `limit ${limits.fragments} úlomků dlaždice ${key}`); continue;
    }
    const trial = assignSlots([...selected, entry], tiles, firstSlot);
    let size;
    try { size = measure(trial); } catch (e) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > limits.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    const overFragments = [...(size.fragments ?? new Map())].find(([, count]) => count > limits.fragments);
    if (overFragments) { blocked.set(entry.key, `limit ${limits.fragments} úlomků dlaždice ${overFragments[0]}`); continue; }
    if (size.partGzip > limits.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    triangles.set(key, next);
    fragments.set(key, nextFragments);
  }
  return { selected: assignSlots(selected, tiles, firstSlot), blocked, triangles };
}
