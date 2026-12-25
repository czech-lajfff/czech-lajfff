// Čistá pravidla společného výběru Q05 (Praha 6, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q05_TILES = Object.freeze([[-7, -1], [-7, 0], [-7, -2], [-7, 1]]);
export const Q05_FIRST_SLOT = 31024;
export const LOD1_MARGIN = 64;
export const Q05_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-7/-1', ['58-0', '58-1']],
  ['-7/0', ['58-1']],
  ['-7/-2', ['58-0', '58-1']],
  ['-7/1', ['58-1']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-05.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení Q05 a uvnitř podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(Q05_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-05.`);
  }
  if (entries.length > Q05_LIMITS.slots) throw new Error(`Překročen blok ${Q05_LIMITS.slots} slotů oddílu p6-05.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q05_FIRST_SLOT + i }));
}

/** Hladový výběr napříč oddílem; LOD0 a LOD1 se omezují odděleně na každé dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!Q05_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-05.`);
    if (selected.length >= Q05_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q05_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= Q05_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q05_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q05_LIMITS.tileTriangles || next.lod1 > Q05_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q05_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q05_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q05_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q05_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q05_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q05_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
