// Čistá pravidla společného výběru V28 (Praha 8 – sever; oddíl p8-28).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V28_TILES = Object.freeze([[2, -11], [7, -11], [7, -10]]);
// Slotový blok p8-28 přidělený v p8-streams.json: 21352–21607.
export const V28_FIRST_SLOT = 21352;
export const V28_LOD1_MARGIN = 64;
export const V28_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['2/-11', ['26-8', '26-9']],
  ['7/-11', ['25-8', '25-9']],
  ['7/-10', ['25-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-28.`);
  return [...sheets];
}

/** Sloty jsou souvislé, nejprve podle pořadí dlaždic oddílu a pak výběru. */
export function assignSlots(entries) {
  const order = new Map(V28_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-28.`);
  }
  if (entries.length > V28_LIMITS.slots) throw new Error(`Oddíl p8-28 překračuje ${V28_LIMITS.slots} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V28_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * LOD0 a LOD1 mají každý limit 2 000; výběr drží LOD1 nejvýše na 1 936,
 * protože sloučený blok může odhad navýšit až o 56 trojúhelníků.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V28_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-28.`);
    if (selected.length >= V28_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V28_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V28_LIMITS.tileTriangles ||
        next.lod1 > V28_LIMITS.tileTriangles - V28_LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V28_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${V28_LOD1_MARGIN}, strop ${V28_LIMITS.tileTriangles - V28_LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, row]) => (row.fragments ?? 0) > V28_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V28_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, row]) => row.binGzip > V28_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V28_LIMITS.partGzip) {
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
