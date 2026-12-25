// Čistá pravidla společného výběru V07 (Praha 8, oddíl p8-07).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const P8V07_TILES = Object.freeze([[7, -4], [6, -2], [9, -6]]);
export const P8V07_FIRST_SLOT = 14536;
export const LOD1_MARGIN = 64;
export const P8V07_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  lod1Margin: LOD1_MARGIN, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['7/-4', ['55-0', '55-1']],
  ['6/-2', ['55-1']],
  ['9/-6', ['54-0', '55-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-07.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a uvnitř podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(P8V07_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-07.`);
  }
  if (entries.length > P8V07_LIMITS.slots) throw new Error('Oddíl p8-07 překračuje 128 slotů.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: P8V07_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem. Trojúhelníky LOD0 a LOD1
 * se rozpočtují samostatně pro každou dlaždici; pro LOD1 se ponechá rezerva 64.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!P8V07_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-07.`);
    if (selected.length >= P8V07_LIMITS.slots) {
      blocked.set(entry.key, 'limit 128 slotů oddílu'); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P8V07_LIMITS.tileTriangles ||
        next.lod1 > P8V07_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +2 000 tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${P8V07_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > P8V07_LIMITS.slots);
    if (overObjects) { blocked.set(entry.key, `limit 128 objektů na dlaždici ${overObjects[0]} (${overObjects[1].objects})`); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > P8V07_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit 8 fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > P8V07_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > P8V07_LIMITS.partGzip) {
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
