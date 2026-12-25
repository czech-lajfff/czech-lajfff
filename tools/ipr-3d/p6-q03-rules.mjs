// Čistá pravidla společného výběru Q03 (Praha 6, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { buildingSheetExtent } from './building-sheets.mjs';
import { krovakBounds } from './projection.mjs';

export const Q03_TILES = Object.freeze([[-5, -4], [-6, -2], [-6, 1], [-3, -6]]);
export const Q03_FIRST_SLOT = 30512;
export const LOD1_MARGIN = 64;
export const Q03_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const SHEETS = new Map([
  ['-5/-4', ['57-0', '58-0']],
  ['-6/-2', ['57-0', '58-0', '58-1']],
  ['-6/1', ['58-1']],
  ['-3/-6', ['27-9', '57-0']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p6-03.`);
  return [...sheets];
}

/** Ověří, že obálka půdorysu s lemováním 100 m leží v sjednocení obálek SHP. */
export function coveredBySheets(points, sheets, padding = 100) {
  if ((!Array.isArray(points) && !ArrayBuffer.isView(points)) || points.length < 6 || points.length % 2 ||
      !Array.from(points).every(Number.isFinite) || !Array.isArray(sheets) || !sheets.length ||
      !Number.isFinite(padding) || padding < 0) return false;
  const coords = Array.from(points);
  const xs = coords.filter((_, i) => i % 2 === 0), zs = coords.filter((_, i) => i % 2 === 1);
  const box = krovakBounds([Math.min(...xs) - padding, Math.min(...zs) - padding,
    Math.max(...xs) + padding, Math.max(...zs) + padding]);
  const extents = sheets.map(buildingSheetExtent);
  const xCuts = [...new Set([box[0], box[2], ...extents.flatMap(e => [Math.max(box[0], e[0]), Math.min(box[2], e[2])])])]
    .filter(x => x >= box[0] && x <= box[2]).sort((a, b) => a - b);
  const yCuts = [...new Set([box[1], box[3], ...extents.flatMap(e => [Math.max(box[1], e[1]), Math.min(box[3], e[3])])])]
    .filter(y => y >= box[1] && y <= box[3]).sort((a, b) => a - b);
  for (let xi = 0; xi + 1 < xCuts.length; xi++) for (let yi = 0; yi + 1 < yCuts.length; yi++) {
    const x = (xCuts[xi] + xCuts[xi + 1]) / 2, y = (yCuts[yi] + yCuts[yi + 1]) / 2;
    if (!extents.some(([minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY)) return false;
  }
  return true;
}

/** Sloty se přidělují souvisle od začátku oddílu, v pořadí vybraných záznamů. */
export function assignSlots(entries) {
  for (const entry of entries) if (!SHEETS.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p6-03.`);
  }
  if (entries.length > Q03_LIMITS.slots) throw new Error(`Oddíl p6-03 překračuje blok ${Q03_LIMITS.slots} slotů.`);
  return entries.map((entry, i) => ({ ...entry, slot: Q03_FIRST_SLOT + i }));
}

/** Společný hladový výběr podle přínosu/ceny; limity geometrie jsou po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const counts = new Map(), levels = new Map();
  const zero = { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = tileKey(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-03.`);
    if (selected.length >= Q03_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q03_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= Q03_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q03_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? zero;
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q03_LIMITS.tileTriangles || next.lod1 > Q03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q03_LIMITS.tileTriangles} tris celé dlaždice ${tile} ` +
        `(odhad ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q03_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > Q03_LIMITS.objectsPerTile);
    if (overObjects) { blocked.set(entry.key, `limit ${Q03_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]}`); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q03_LIMITS.fragments);
    if (overFragments) { blocked.set(entry.key, `limit ${Q03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue; }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q03_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q03_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
    levels.set(tile, next);
  }
  return { selected: assignSlots(selected), blocked,
    triangles: new Map([...levels].map(([tile, sum]) => [tile, { ...sum, max: Math.max(sum.lod0, sum.lod1) }])), counts };
}

export { tileWindow };
