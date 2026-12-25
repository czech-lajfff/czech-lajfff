// Čistá pravidla společného výběru Q08 (čtyři dlaždice, oddíl p6-08).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q08_TILES = Object.freeze([[-8, 1], [-6, -6], [-5, -7], [-7, -5]]);
export const Q08_FIRST_SLOT = 31792;
export const LOD1_MARGIN = 64;
export const Q08_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-8/1', ['58-1']],
  ['-6/-6', ['27-9', '28-9', '57-0', '58-0']],
  ['-5/-7', ['27-9']],
  ['-7/-5', ['28-9', '58-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-08.`);
  return [...sheets];
}

/** Sloty oddílu p6-08 jsou souvislé od 31792; pořadí určuje společný výběr. */
export function assignSlots(entries) {
  for (const entry of entries) if (!SHEETS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-08.`);
  }
  if (entries.length > Q08_LIMITS.slots) throw new Error(`Překročen blok ${Q08_FIRST_SLOT}–32047 oddílu p6-08.`);
  return entries.map((entry, i) => ({ ...entry, slot: Q08_FIRST_SLOT + i }));
}

/** Společný hladový výběr podle přínosu/ceny; LOD0 a LOD1 se hlídají odděleně po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-08.`);
    if (selected.length >= Q08_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q08_LIMITS.slots} slotů oddílu p6-08`); continue;
    }
    const old = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: old.lod0 + entry.lod0Triangles, lod1: old.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q08_LIMITS.tileTriangles || next.lod1 > Q08_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q08_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q08_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > Q08_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q08_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overObjects = [...size.tiles].find(([, value]) => (value.objects ?? 0) > Q08_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit ${Q08_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > Q08_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q08_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, value]) => [tile, { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
