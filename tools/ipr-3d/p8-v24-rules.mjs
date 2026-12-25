// Čistá pravidla společného výběru V24 (Praha 8 – sever, oddíl p8-24).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V24_TILES = Object.freeze([[1, -10], [1, -9], [6, -11], [-4, -10]]);
// Sloty V24 jsou začátkem bloku 20328–20583 z tools/ipr-3d/p8-streams.json.
export const V24_FIRST_SLOT = 20328;
export const LOD1_MARGIN = 64;
export const V24_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['1/-10', ['26-9', '26-8']],
  ['1/-9', ['26-9']],
  ['6/-11', ['25-9', '25-8']],
  ['-4/-10', ['27-9', '27-8']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-24.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V24_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-24.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V24_FIRST_SLOT + i }));
}

/** Hladový výběr napříč oddílem; LOD0 a LOD1 se limitují samostatně. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V24_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-24.`);
    if (selected.length >= V24_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V24_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V24_LIMITS.tileTriangles || next.lod1 > V24_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V24_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V24_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V24_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V24_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V24_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V24_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
