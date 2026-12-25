// Čistá pravidla inventury T14 (Praha 3, 9/-1, oddíl p3-14).
// Výběr je společný pro celý oddíl a pro variantu B rozpočítává LOD0 a LOD1 zvlášť.
export const T14_TILES = Object.freeze([[9, -1]]);
export const T14_FIRST_SLOT = 7000 + (14 - 1) * 128;
export const T14_LIMITS = Object.freeze({
  slots: 128,
  tileTriangles: 2_000,
  lod1Margin: 32,
  binGzip: 16 * 1024,
  partGzip: 48 * 1024,
  fragments: 8,
});

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const rank = rows => [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost ||
  b.areaM2 - a.areaM2 || a.osmId - b.osmId);

/** Okno soutěže IPR: dlaždice 500 m s lemem 100 m. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  if (tileKey(tile) !== '9/-1') throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p3-14.`);
  return ['55-1'];
}

/** Přínos/cena používá max(ΔLOD0, ΔLOD1), nikoli součet. */
export function benefitPerCost({ areaM2, gzipBytes, cameraTriangles }) {
  for (const [key, value] of Object.entries({ areaM2, gzipBytes, cameraTriangles })) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Neplatná cena/přínos ${key}.`);
  }
  const normalizedCost = Math.max(gzipBytes / T14_LIMITS.binGzip,
    cameraTriangles / T14_LIMITS.tileTriangles, 1 / T14_LIMITS.slots);
  return areaM2 / normalizedCost;
}

export function assignSlots(entries) {
  const tileOrder = new Map(T14_TILES.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) if (!tileOrder.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-14.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => tileOrder.get(tileKey(a.entry.tile)) - tileOrder.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: T14_FIRST_SLOT + i }));
}

function levelsFor(entry) {
  return Number.isFinite(entry.nearTriangles) && Number.isFinite(entry.farTriangles)
    ? { near: entry.nearTriangles, far: entry.farTriangles }
    : { near: entry.cameraTriangles, far: 0 };
}
const addLevels = (sum, entry) => {
  const levels = levelsFor(entry);
  return { near: sum.near + levels.near, far: sum.far + levels.far };
};
const levelEstimate = ({ near, far }) => Math.max(near, far);

function levelFits({ near, far }) {
  // 32 tris v LOD1 zůstává jako bezpečnostní rezerva při sloučení bloku.
  return near <= T14_LIMITS.tileTriangles && far <= T14_LIMITS.tileTriangles - T14_LIMITS.lod1Margin;
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * measure(trial) vrací přesnou velikost gzip BINů a celé části (manifest + vazby).
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rank(eligible)) {
    const key = tileKey(entry.tile);
    if (selected.length >= T14_LIMITS.slots) {
      blocked.set(entry.key, 'limit 128 slotů oddílu');
      continue;
    }
    const next = addLevels(levels.get(key) ?? { near: 0, far: 0 }, entry);
    if (!levelFits(next)) {
      blocked.set(entry.key, `limit +2 000 tris dlaždice ${key} (odhad max ${levelEstimate(next)}: LOD0 ${next.near}, LOD1 ${next.far})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > T14_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${T14_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > T14_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > T14_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    levels.set(key, next);
  }
  return {
    selected: assignSlots(selected), blocked,
    triangles: new Map([...levels].map(([key, sum]) => [key, levelEstimate(sum)])),
    levels,
  };
}
