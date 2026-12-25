// Čistá pravidla společného výběru R01 (Praha 5, oddíl p5-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R01_TILES = Object.freeze([[-3, 2], [-4, 2], [-3, 3], [-4, 3]]);
export const R01_FIRST_SLOT = 24000;
export const LOD1_MARGIN = 64;
export const R01_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-3/2', ['57-1', '57-2']], ['-4/2', ['57-1', '57-2', '58-1', '58-2']],
  ['-3/3', ['57-2']], ['-4/3', ['57-2', '58-2']],
]);

export function sheetsFor(tile) {
  const key = `${tile[0]}/${tile[1]}`;
  const sheets = SHEETS.get(key);
  if (!sheets) throw new Error(`Dlaždice ${key} nepatří oddílu p5-01.`);
  return [...sheets];
}

const tileKey = tile => `${tile[0]}/${tile[1]}`;

const assigned = (entries, firstSlot = R01_FIRST_SLOT) => entries.map((entry, i) => ({ ...entry, slot: firstSlot + i }));

/** Sloty náleží jen čtyřem dlaždicím R01 a navazují bez mezer od 24000. */
export function assignSlots(entries, firstSlot = R01_FIRST_SLOT) {
  if (entries.length > R01_LIMITS.slots) throw new Error(`limit bloku ${R01_LIMITS.slots} slotů oddílu p5-01`);
  const allowed = new Set(R01_TILES.map(tileKey));
  for (const entry of entries) if (!allowed.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p5-01.`);
  }
  return assigned(entries, firstSlot);
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem; limity trojúhelníků se vedou
 * samostatně pro LOD0 a LOD1 v každé dlaždici. Měření přesného BIN/oddílu
 * provádí callback nad skutečným převodem všech dosud vybraných střech.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  const zero = () => ({ lod0: 0, lod1: 0 });
  for (const entry of rankByBenefit(eligible)) {
    const tile = tileKey(entry.tile);
    if (!R01_TILES.some(t => tileKey(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-01.`);
    if (selected.length >= R01_LIMITS.slots) {
      blocked.set(entry.key, `limit bloku ${R01_LIMITS.slots} slotů oddílu`); continue;
    }
    if (selected.filter(row => tileKey(row.tile) === tile).length >= R01_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R01_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? zero();
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R01_LIMITS.tileTriangles || next.lod1 > R01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let trial, size;
    try {
      trial = assignSlots([...selected, entry]);
      size = measure(trial);
    } catch (e) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map(R01_TILES.map(t => {
    const tile = tileKey(t), row = levels.get(tile) ?? zero();
    return [tile, { ...row, max: Math.max(row.lod0, row.lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles };
}
