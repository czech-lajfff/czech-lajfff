// Čistá pravidla společného výběru Q18 (Praha 6; čtyři dlaždice; oddíl p6-18).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q18_TILES = Object.freeze([[-11, 2], [-10, -6], [-11, -4], [-5, -11]]);
export const Q18_FIRST_SLOT = 34352;
export const LOD1_MARGIN = 64;
export const Q18_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-11/2', ['59-1']],
  ['-10/-6', ['28-9', '29-9', '58-0', '59-0']],
  ['-11/-4', ['58-0', '59-0']],
  ['-5/-11', ['27-8']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;
const order = new Map(Q18_TILES.map((tile, i) => [key(tile), i]));

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-18.`);
  return [...sheets];
}

/** Sloty v p6-18 jsou souvislé od 34352 a řadí dlaždice podle přidělení Q18. */
export function assignSlots(entries) {
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-18.`);
  }
  if (entries.length > Q18_LIMITS.slots) {
    throw new Error(`Oddíl p6-18 překračuje blok ${Q18_FIRST_SLOT}–${Q18_FIRST_SLOT + Q18_LIMITS.slots - 1}.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q18_FIRST_SLOT + i }));
}

/** Hladový výběr přes celý oddíl; každý stav LOD se omezuje pro každou dlaždici zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), objectsPerTile = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!order.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-18.`);
    if (selected.length >= Q18_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q18_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((objectsPerTile.get(tile) ?? 0) >= Q18_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q18_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q18_LIMITS.tileTriangles || next.lod1 > Q18_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q18_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q18_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, row]) => (row.fragments ?? 0) > Q18_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q18_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, row]) => row.binGzip > Q18_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > Q18_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectsPerTile.set(tile, (objectsPerTile.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
