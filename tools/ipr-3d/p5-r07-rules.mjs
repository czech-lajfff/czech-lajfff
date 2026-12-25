// Čistá pravidla společného výběru R07 (Praha 5, oddíl p5-07).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R07_TILES = Object.freeze([[-7, 4], [-5, 6], [-3, 7], [-8, 3]]);
export const R07_FIRST_SLOT = 25536;
export const LOD1_MARGIN = 64;
export const R07_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const TILE_ORDER = new Map(R07_TILES.map((tile, i) => [tileKey(tile), i]));
const SHEETS = new Map([
  ['-7/4', ['58-2']],
  ['-5/6', ['58-2', '58-3']],
  ['-3/7', ['57-3']],
  ['-8/3', ['58-1', '58-2']],
]);

export function sheetsFor(tile) {
  const key = tileKey(tile), sheets = SHEETS.get(key);
  if (!sheets) throw new Error(`Dlaždice ${key} nepatří oddílu p5-07.`);
  return [...sheets];
}

/** Sloty p5-07 jsou souvislé od 25536 a řazené dle dlaždic oddílu. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p5-07.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => TILE_ORDER.get(tileKey(a.entry.tile)) - TILE_ORDER.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R07_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 se omezují odděleně po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), totals = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const key = tileKey(entry.tile);
    if (!TILE_ORDER.has(key)) throw new Error(`Dlaždice ${key} nepatří oddílu p5-07.`);
    if (selected.length >= R07_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R07_LIMITS.slots} slotů oddílu`); continue;
    }
    const prev = totals.get(key) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: prev.lod0 + entry.lod0Triangles, lod1: prev.lod1 + entry.lod1Triangles };
    if (next.lod0 > R07_LIMITS.tileTriangles || next.lod1 > R07_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R07_LIMITS.tileTriangles} tris dlaždice ${key} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R07_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R07_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R07_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R07_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R07_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    totals.set(key, next);
  }
  const triangles = new Map([...totals].map(([key, value]) => [key, { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
