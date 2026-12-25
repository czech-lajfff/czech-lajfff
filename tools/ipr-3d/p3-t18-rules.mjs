// Čistá pravidla inventury a výběru T18 pro oddíl p3-18.
// Limity varianty B platí na každou úroveň LOD zvlášť; rozpočet je max(ΔLOD0, ΔLOD1).
import { LOD1_MARGIN } from './p2-variant-b.mjs';

const tileKey = tile => `${tile[0]}/${tile[1]}`;

export const T18_TILES = Object.freeze([[7, 0], [7, 1], [6, 1], [8, 1], [8, 2]]);
export const T18_FIRST_SLOT = 7000 + (18 - 1) * 128;
export const T18_LIMITS = Object.freeze({
  slots: 128,
  fragments: 8,
  tileTriangles: 2000,
  binGzip: 16 * 1024,
  partGzip: 48 * 1024,
});
export const T18_LOD1_LIMIT = T18_LIMITS.tileTriangles - LOD1_MARGIN;

const SHEETS = new Map([
  ['7/0', ['55-1', '55-2']],
  ['7/1', ['55-1', '55-2']],
  ['6/1', ['55-1', '55-2', '56-1', '56-2']],
  ['8/1', ['55-1', '55-2']],
  ['8/2', ['55-2']],
]);

/** Obdélník okna dlaždice 500 m se 100m lemem pro soutěž sousedních obrysů. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatná dlaždice nebo lem.');
  }
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p3-18.`);
  return [...sheets];
}

/** Sloty se přidělují po dlaždicích v pořadí oddílu, uvnitř dle pořadí výběru. */
export function assignSlots(entries, tiles = T18_TILES, firstSlot = T18_FIRST_SLOT) {
  const order = new Map(tiles.map((tile, index) => [tileKey(tile), index]));
  for (const entry of entries) if (!order.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-18.`);
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: firstSlot + index }));
}

function rankByBenefit(rows) {
  return [...rows].sort((a, b) => b.benefitPerCost - a.benefitPerCost || b.areaM2 - a.areaM2 || a.osmId - b.osmId);
}

/**
 * Hladový výběr podle přínosu/ceny přes celý oddíl p3-18. Součty ΔLOD0 a ΔLOD1
 * se udržují samostatně a limit se vztahuje pouze na jejich maximum.
 * `measure` přesně změří BINy a gzip velikost celého oddílu.
 */
export function selectAcrossTiles(eligible, measure, limits = T18_LIMITS,
  tiles = T18_TILES, firstSlot = T18_FIRST_SLOT) {
  const selected = [], blocked = new Map(), triangles = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const key = tileKey(entry.tile);
    if (selected.length >= limits.slots) {
      blocked.set(entry.key, `limit ${limits.slots} slotů oddílu`);
      continue;
    }
    const current = triangles.get(key) ?? { lod0: 0, lod1: 0, fragments: 0, max: 0 };
    const lod0 = current.lod0 + Math.max(0, entry.lod0Triangles ?? 0);
    const lod1 = current.lod1 + Math.max(0, entry.lod1Triangles ?? 0);
    const fragments = current.fragments + Math.max(0, entry.fragments ?? 0);
    const max = Math.max(lod0, lod1);
    if (lod0 > limits.tileTriangles || lod1 > limits.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key,
        `limit varianty B dlaždice ${key} (LOD0 ${lod0}/${limits.tileTriangles}, ` +
        `LOD1 ${lod1}/${limits.tileTriangles - LOD1_MARGIN} po rezervě ${LOD1_MARGIN})`);
      continue;
    }
    if (fragments > limits.fragments) {
      blocked.set(entry.key, `limit ${limits.fragments} úlomků dlaždice ${key} (odhad ${fragments})`);
      continue;
    }
    const trial = assignSlots([...selected, entry], tiles, firstSlot);
    let size;
    try { size = measure(trial); } catch (error) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`);
      continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overBin = [...size.tiles].find(([, tile]) => tile.binGzip > limits.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B gzip)`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > limits.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${limits.fragments} úlomků ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    if (size.partGzip > limits.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B gzip)`);
      continue;
    }
    selected.push(entry);
    triangles.set(key, { lod0, lod1, fragments, max });
  }
  return { selected: assignSlots(selected, tiles, firstSlot), blocked, triangles };
}
