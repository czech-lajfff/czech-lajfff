// Čistá pravidla výběru T09: jediná dlaždice Prahy 3, oddíl p3-09.
// Limity jsou na LOD0 a LOD1 samostatně; jejich přírůstky se nesčítají.
export const T09_TILES = Object.freeze([[6, 2]]);
export const T09_FIRST_SLOT = 8024;
export const T09_LIMITS = Object.freeze({
  objects: 128,
  fragments: 8,
  tileTriangles: 2000,
  binGzipBytes: 16 * 1024,
  partGzipBytes: 48 * 1024,
});

const tileKey = tile => `${tile[0]}/${tile[1]}`;

/** Okno soutěže dlaždice včetně 100m lemu. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatná dlaždice nebo lem.');
  }
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  if (tileKey(tile) !== '6/2') throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p3-09.`);
  return ['55-2', '56-2'];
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
  const eps = 1e-10;
  return Math.abs(cross) <= eps * scale && x >= Math.min(ax, bx) - eps && x <= Math.max(ax, bx) + eps &&
    z >= Math.min(az, bz) - eps && z <= Math.max(az, bz) + eps;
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

/** Cena je největší samostatná spotřeba (LOD0, LOD1, BIN nebo slot), nikdy jejich součet. */
export function benefitPerCost({ areaM2, gzipBytes, lod0Triangles, lod1Triangles }) {
  for (const [key, value] of Object.entries({ areaM2, gzipBytes, lod0Triangles, lod1Triangles })) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Neplatná cena/přínos ${key}.`);
  }
  const triangleCost = Math.max(lod0Triangles, lod1Triangles);
  const normalizedCost = Math.max(gzipBytes / T09_LIMITS.binGzipBytes, triangleCost / T09_LIMITS.tileTriangles,
    1 / T09_LIMITS.objects);
  return areaM2 / normalizedCost;
}

function rankByBenefit(entries) {
  return [...entries].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

/** Sloty v pořadí dlaždic oddílu a výběrovém pořadí uvnitř dlaždice. */
export function assignSlots(entries) {
  if (entries.some(entry => tileKey(entry.tile) !== '6/2')) throw new Error('Dlaždice nepatří oddílu p3-09.');
  return entries.map((entry, i) => ({ ...entry, slot: T09_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; měří obě LOD zvlášť a přesné gzip oddílu. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), triangles = new Map([['6/2', { lod0: 0, lod1: 0 }]]);
  let fragments = 0;
  for (const entry of rankByBenefit(eligible)) {
    if (selected.length >= T09_LIMITS.objects) {
      blocked.set(entry.key, `limit ${T09_LIMITS.objects} objektů oddílu`); continue;
    }
    const current = triangles.get(tileKey(entry.tile)) ?? { lod0: 0, lod1: 0 };
    const lod0Delta = entry.lod0Delta ?? entry.lod0Triangles;
    const lod1Delta = entry.lod1Delta ?? entry.lod1Triangles;
    const next = { lod0: current.lod0 + lod0Delta, lod1: current.lod1 + lod1Delta };
    const worst = Math.max(next.lod0, next.lod1);
    if (worst > T09_LIMITS.tileTriangles) {
      blocked.set(entry.key, `limit +${T09_LIMITS.tileTriangles} tris dlaždice 6/2; ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}`);
      continue;
    }
    if (fragments + (entry.fragments ?? 0) > T09_LIMITS.fragments) {
      blocked.set(entry.key, `limit ${T09_LIMITS.fragments} fragmentů oddílu`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); } catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const bin = [...size.tiles].find(([, tile]) => tile.binGzip > T09_LIMITS.binGzipBytes);
    if (bin) { blocked.set(entry.key, `limit BIN 16 KiB gzip (${bin[1].binGzip} B)`); continue; }
    if (size.fragments > T09_LIMITS.fragments) {
      blocked.set(entry.key, `limit ${T09_LIMITS.fragments} fragmentů oddílu (${size.fragments})`); continue;
    }
    if (size.partGzip > T09_LIMITS.partGzipBytes) {
      blocked.set(entry.key, `limit oddílu 48 KiB gzip (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    triangles.set(tileKey(entry.tile), next);
    fragments += entry.fragments ?? 0;
  }
  return { selected: assignSlots(selected), blocked, triangles, fragments };
}
