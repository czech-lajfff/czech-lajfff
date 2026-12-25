// Čistá pravidla společného výběru R20 (Praha 5, oddíl p5-20).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R20_TILES = Object.freeze([[-7, 10], [-5, 11], [-12, 5], [-10, 8]]);
export const R20_FIRST_SLOT = 28864;
export const LOD1_MARGIN = 64;
export const R20_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const key = tile => `${tile[0]}/${tile[1]}`;
const tileOrder = new Map(R20_TILES.map((tile, index) => [key(tile), index]));
const SHEETS = new Map([
  ['-7/10', ['58-3', '58-4']],
  ['-5/11', ['58-3', '58-4']],
  ['-12/5', ['59-2']],
  ['-10/8', ['59-3']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-20.`);
  return [...sheets];
}

/** Sloty v oddílu p5-20 začínají souvisle od 28864; pořadí dlaždic určuje přidělení. */
export function assignSlots(entries) {
  for (const entry of entries) if (!tileOrder.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-20.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => tileOrder.get(key(a.entry.tile)) - tileOrder.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R20_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny přes všechny dlaždice oddílu. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!tileOrder.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-20.`);
    if (selected.length >= R20_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R20_LIMITS.slots} slotů oddílu`); continue;
    }
    if (selected.filter(row => key(row.tile) === tile).length >= R20_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R20_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R20_LIMITS.tileTriangles || next.lod1 > R20_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R20_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R20_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R20_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R20_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R20_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R20_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
