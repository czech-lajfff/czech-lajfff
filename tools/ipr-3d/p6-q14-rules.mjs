// Čistá pravidla společného výběru Q14 (Praha 6, čtyři dlaždice; oddíl p6-14).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q14_TILES = Object.freeze([[-9, -5], [-10, -2], [-10, 1], [-10, -3]]);
export const Q14_FIRST_SLOT = 33328;
export const Q14_SLOT_BLOCK = 256;
export const LOD1_MARGIN = 64;
export const Q14_LIMITS = Object.freeze({ objectsPerTile: 128, slots: Q14_SLOT_BLOCK,
  fragments: 8, tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-9/-5', ['28-9', '58-0']],
  ['-10/-2', ['58-0', '58-1', '59-0', '59-1']],
  ['-10/1', ['58-1', '59-1']],
  ['-10/-3', ['58-0', '59-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-14.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení Q14 a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(Q14_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-14.`);
  }
  if (entries.length > Q14_SLOT_BLOCK) throw new Error(`Oddíl p6-14 překročil blok ${Q14_SLOT_BLOCK} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q14_FIRST_SLOT + i }));
}

/** Výběr podle přínosu/ceny; limity objektů, LOD0 i LOD1 platí pro každou dlaždici zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!Q14_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-14.`);
    if (selected.length >= Q14_LIMITS.slots) {
      blocked.set(entry.key, `konec bloku ${Q14_FIRST_SLOT}–${Q14_FIRST_SLOT + Q14_SLOT_BLOCK - 1} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= Q14_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q14_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q14_LIMITS.tileTriangles || next.lod1 > Q14_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q14_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q14_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > Q14_LIMITS.objectsPerTile);
    if (overObjects) { blocked.set(entry.key, `limit ${Q14_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]}`); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q14_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q14_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q14_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q14_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles, counts };
}
