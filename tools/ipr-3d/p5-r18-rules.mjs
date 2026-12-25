// Pravidla společného výběru R18 (Praha 5, oddíl p5-18).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R18_TILES = Object.freeze([[-6, 10], [-12, 3], [-9, 8], [-4, 11]]);
export const R18_FIRST_SLOT = 28352;
export const LOD1_MARGIN = 64;
export const R18_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_SHEETS = new Map([
  ['-6/10', ['58-3', '58-4']],
  ['-12/3', ['59-1', '59-2']],
  ['-9/8', ['58-3', '59-3']],
  ['-4/11', ['57-4', '58-4']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = TILE_SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-18.`);
  return [...sheets];
}

/** Sloty v oddílu p5-18 tvoří souvislý prefix bloku 28352–28607. */
export function assignSlots(entries) {
  if (entries.length > R18_LIMITS.slots) throw new Error(`Oddíl p5-18 překročil blok ${R18_LIMITS.slots} slotů.`);
  const perTile = new Map();
  for (const entry of entries) {
    const tile = key(entry.tile);
    if (!TILE_SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-18.`);
    const count = (perTile.get(tile) ?? 0) + 1;
    if (count > R18_LIMITS.objectsPerTile) throw new Error(`Dlaždice ${tile} překročila limit ${R18_LIMITS.objectsPerTile} objektů.`);
    perTile.set(tile, count);
  }
  return entries.map((entry, i) => ({ ...entry, slot: R18_FIRST_SLOT + i }));
}

/** Výběr podle přínosu/ceny; LOD0 a LOD1 mají oddělené limity pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const counts = new Map(R18_TILES.map(tile => [key(tile), { objects: 0, lod0: 0, lod1: 0 }]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), used = counts.get(tile);
    if (!used) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-18.`);
    if (selected.length >= R18_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R18_LIMITS.slots} slotů oddílu p5-18`); continue;
    }
    if (used.objects >= R18_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R18_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const lod0 = used.lod0 + entry.lod0Triangles;
    const lod1 = used.lod1 + entry.lod1Triangles;
    if (lod0 > R18_LIMITS.tileTriangles || lod1 > R18_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R18_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R18_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R18_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R18_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R18_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R18_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    used.objects++;
    used.lod0 = lod0;
    used.lod1 = lod1;
  }
  const triangles = new Map(R18_TILES.map(tile => {
    const label = key(tile), { lod0, lod1 } = counts.get(label);
    return [label, { lod0, lod1, max: Math.max(lod0, lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles };
}
