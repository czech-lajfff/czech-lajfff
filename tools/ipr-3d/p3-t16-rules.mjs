// Čistá pravidla společného výběru T16 (dlaždice 10/−2, oddíl p3-16).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { LOD1_MARGIN } from './p2-variant-b.mjs';

export { tileWindow };

export const T16_TILES = Object.freeze([[10, -2]]);
// Blok oddílu p3-16: 7000 + (16 − 1) · 128 = 8920.
export const T16_FIRST_SLOT = 7000 + (16 - 1) * 128;
export const T16_LOD1_MARGIN = 2 * LOD1_MARGIN;
export const T16_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([['10/-2', ['54-1', '55-1']]]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p3-16.`);
  return [...sheets];
}

export function assignSlots(entries) {
  const order = new Map(T16_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p3-16.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: T16_FIRST_SLOT + i }));
}

/** Výběr podle přínosu/ceny; rozpočet bere maximum samostatných ΔLOD0 a ΔLOD1. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  let lod0 = 0, lod1 = 0;
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (selected.length >= T16_LIMITS.slots) {
      blocked.set(entry.key, `limit ${T16_LIMITS.slots} slotů oddílu`); continue;
    }
    const nextLod0 = lod0 + entry.lod0Triangles;
    const nextLod1 = lod1 + entry.lod1Triangles;
    // Odhad LOD1 po budovách sloučený blok podhodnocuje. Na 10/−2 i s rezervou LOD1_MARGIN
    // (odhad 1 967) sestava 14 naměřila ΔLOD1 2 023, proto dvojnásobná rezerva T16_LOD1_MARGIN.
    if (nextLod0 > T16_LIMITS.tileTriangles || nextLod1 > T16_LIMITS.tileTriangles - T16_LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${T16_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${T16_LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > T16_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${T16_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > T16_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > T16_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    lod0 = nextLod0;
    lod1 = nextLod1;
  }
  const totals = new Map();
  if (selected.length) totals.set(key(T16_TILES[0]), { lod0, lod1, max: Math.max(lod0, lod1) });
  return { selected: assignSlots(selected), blocked, triangles: totals };
}
