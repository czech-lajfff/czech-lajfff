// Čistá pravidla společného výběru O02 (Praha 9; oddíl p9-02).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const O02_TILES = Object.freeze([[10, -5], [11, -2], [11, -3], [10, -6]]);
export const O02_FIRST_SLOT = 42144;
export const O02_SLOT_COUNT = 256;
export const LOD1_MARGIN = 64;
export const O02_LIMITS = Object.freeze({ slots: O02_SLOT_COUNT, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['10/-5', ['54-0', '55-0']],
  ['11/-2', ['54-1']],
  ['11/-3', ['54-1']],
  ['10/-6', ['54-0', '55-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p9-02.`);
  return [...sheets];
}

/** Sloty jsou souvislé od začátku bloku a řadí se podle dlaždic O02. */
export function assignSlots(entries) {
  const order = new Map(O02_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p9-02.`);
  }
  if (entries.length > O02_SLOT_COUNT) throw new Error(`Blok slotů ${O02_FIRST_SLOT}–${O02_FIRST_SLOT + O02_SLOT_COUNT - 1} nestačí.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: O02_FIRST_SLOT + i }));
}

/** Hladový společný výběr podle přínosu/ceny; LOD0 a LOD1 mají vlastní limity. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!O02_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p9-02.`);
    if (selected.length >= O02_LIMITS.slots) {
      blocked.set(entry.key, `limit ${O02_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= O02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${O02_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > O02_LIMITS.tileTriangles || next.lod1 > O02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${O02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${O02_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > O02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${O02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > O02_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > O02_LIMITS.partGzip) {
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
