// Čistá pravidla společného výběru V25 (dlaždice −2/−10, 6/−10, 8/−9; oddíl p8-25).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V25_TILES = Object.freeze([[-2, -10], [6, -10], [8, -9]]);
// Blok oddílu p8-25: 20584–20839.
export const V25_FIRST_SLOT = 20584;
export const LOD1_MARGIN = 64;
export const V25_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['-2/-10', ['26-8', '26-9', '27-8', '27-9']],
  ['6/-10', ['25-9']],
  ['8/-9', ['25-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-25.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V25_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-25.`);
  }
  if (entries.length > V25_LIMITS.slots) throw new Error(`Blok slotů p8-25 má jen ${V25_LIMITS.slots} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V25_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * Rozpočet +2 000 tris platí pro každou dlaždici a každý stav zvlášť;
 * pás LOD0/LOD1 se nezapočítává jako součet.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V25_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-25.`);
    if (selected.length >= V25_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V25_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V25_LIMITS.tileTriangles ||
        next.lod1 > V25_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V25_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V25_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V25_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V25_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V25_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V25_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
