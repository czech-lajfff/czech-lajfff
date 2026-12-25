// Čistá pravidla společného výběru F01 (Praha-Nebušice, oddíl pneb-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const F01_TILES = Object.freeze([[-10, -7], [-11, -6], [-11, -7], [-12, -6]]);
export const F01_FIRST_SLOT = 42656;
export const LOD1_MARGIN = 64;
export const F01_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-10/-7', ['28-9']],
  ['-11/-6', ['28-9', '29-9']],
  ['-11/-7', ['28-9', '29-9']],
  ['-12/-6', ['29-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu pneb-01.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a záznamy podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(F01_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu pneb-01.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: F01_FIRST_SLOT + i }));
}

/** Hladový výběr přes všechny dlaždice; LOD0 a LOD1 mají oddělené stropy. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!F01_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu pneb-01.`);
    if (selected.length >= F01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${F01_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > F01_LIMITS.tileTriangles || next.lod1 > F01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${F01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${F01_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > F01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${F01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > F01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > F01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles, levels };
}
