// Čistá pravidla společného výběru Q17 (Praha 6, čtyři dlaždice oddílu p6-17).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q17_TILES = Object.freeze([[-11, -2], [-11, 1], [-9, -7], [-11, -3]]);
export const Q17_FIRST_SLOT = 34096;
export const LOD1_MARGIN = 64;
export const Q17_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_SHEETS = new Map([
  ['-11/-2', ['58-0', '59-0']],
  ['-11/1', ['59-1']],
  ['-9/-7', ['28-9']],
  ['-11/-3', ['58-0', '59-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = TILE_SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-17.`);
  return [...sheets];
}

/** Sloty vybíraných střech jsou souvislé od 34096 v pořadí společného výběru. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_SHEETS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-17.`);
  }
  if (entries.length > Q17_LIMITS.slots) throw new Error('Oddíl p6-17 překračuje blok 34096–34351.');
  return entries.map((entry, i) => ({ ...entry, slot: Q17_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají nezávislé meze na každé dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), objectsPerTile = new Map();
  const empty = { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), used = levels.get(tile) ?? empty;
    if (!TILE_SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-17.`);
    if (selected.length >= Q17_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q17_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((objectsPerTile.get(tile) ?? 0) >= Q17_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q17_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const next = { lod0: used.lod0 + entry.lod0Triangles, lod1: used.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q17_LIMITS.tileTriangles || next.lod1 > Q17_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q17_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q17_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, v]) => (v.fragments ?? 0) > Q17_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q17_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, v]) => v.binGzip > Q17_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q17_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectsPerTile.set(tile, (objectsPerTile.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, sum]) => [tile, { ...sum, max: Math.max(sum.lod0, sum.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
