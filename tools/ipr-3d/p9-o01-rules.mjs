// Čistá pravidla společného výběru O01 (Praha 9, oddíl p9-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const O01_TILES = Object.freeze([[9, -4], [9, -5], [10, -3], [10, -4]]);
export const O01_FIRST_SLOT = 39584;
export const LOD1_MARGIN = 64;
export const O01_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_ORDER = new Map(O01_TILES.map((tile, i) => [`${tile[0]}/${tile[1]}`, i]));
const SHEETS = new Map([
  ['9/-4', ['54-0', '54-1', '55-0', '55-1']],
  ['9/-5', ['54-0', '55-0']],
  ['10/-3', ['54-1', '55-1']],
  ['10/-4', ['54-0', '54-1', '55-0', '55-1']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p9-01.`);
  return [...sheets];
}

/** Sloty řadí dlaždice v přiděleném pořadí a uvnitř dle výběru; blok začíná 39584. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p9-01.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => TILE_ORDER.get(key(a.entry.tile)) - TILE_ORDER.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: O01_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny přes oddíl; LOD0/LOD1 i počet objektů se hlídají po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const tile of O01_TILES) levels.set(key(tile), { lod0: 0, lod1: 0 });
  for (const tile of O01_TILES) counts.set(key(tile), 0);
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), current = levels.get(tile);
    if (!current) throw new Error(`Dlaždice ${tile} nepatří oddílu p9-01.`);
    if (selected.length >= O01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${O01_LIMITS.slots} slotů oddílu`); continue;
    }
    if (counts.get(tile) >= O01_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${O01_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const lod0 = current.lod0 + entry.lod0Triangles;
    const lod1 = current.lod1 + entry.lod1Triangles;
    if (lod0 > O01_LIMITS.tileTriangles || lod1 > O01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${O01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${O01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => t.objects > O01_LIMITS.objectsPerTile);
    if (overObjects) {
      blocked.set(entry.key, `limit ${O01_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > O01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${O01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > O01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > O01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, { lod0, lod1 });
    counts.set(tile, counts.get(tile) + 1);
  }
  const triangles = new Map(O01_TILES.filter(t => counts.get(key(t))).map(t => {
    const label = key(t), { lod0, lod1 } = levels.get(label);
    return [label, { lod0, lod1, max: Math.max(lod0, lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles, counts };
}
