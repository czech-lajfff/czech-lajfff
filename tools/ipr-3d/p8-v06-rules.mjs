// Čistá pravidla společného výběru V06 (dlaždice 5/−2, 6/−3, 5/−3; oddíl p8-06).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V06_TILES = Object.freeze([[5, -2], [6, -3], [5, -3]]);
export const V06_FIRST_SLOT = 14280;
export const V06_SLOT_COUNT = 256;
export const LOD1_MARGIN = 64;
export const V06_LIMITS = Object.freeze({ slots: V06_SLOT_COUNT, tileObjects: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['5/-2', ['55-1', '56-1']],
  ['6/-3', ['55-0', '55-1']],
  ['5/-3', ['55-0', '55-1', '56-0', '56-1']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-06.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V06_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-06.`);
  }
  if (entries.length > V06_SLOT_COUNT) throw new Error('Blok slotů p8-06 má jen 256 slotů.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V06_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * Rozpočet +2 000 tris platí pro každou dlaždici a každý stav zvlášť;
 * odhad ΔLOD1 má rezervu 64 tris. Při prolnutí se oba stavy nesčítají.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V06_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-06.`);
    if (selected.length >= V06_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V06_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= V06_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${V06_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V06_LIMITS.tileTriangles || next.lod1 > V06_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V06_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V06_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V06_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V06_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V06_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V06_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
