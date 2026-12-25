// Čistá pravidla společného výběru N08 (Praha 10; čtyři dlaždice, oddíl p10-08).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const N08_TILES = Object.freeze([[10, 4], [9, 6], [11, 0], [11, 1]]);
export const N08_FIRST_SLOT = 42400;
export const LOD1_MARGIN = 64;
export const N08_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['10/4', ['54-3', '55-2', '55-3']],
  ['9/6', ['55-3']],
  ['11/0', ['54-1', '54-2', '55-1', '55-2']],
  ['11/1', ['54-2', '55-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;
const tileOrder = new Map(N08_TILES.map((tile, index) => [key(tile), index]));

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p10-08.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a výběr uvnitř dlaždice podle pořadí přínosu/ceny. */
export function assignSlots(entries) {
  for (const entry of entries) if (!tileOrder.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p10-08.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => tileOrder.get(key(a.entry.tile)) - tileOrder.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: N08_FIRST_SLOT + i }));
}

/** Hladový výběr přes oddíl; LOD0 a LOD1 mají samostatný limit celé dlaždice. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!tileOrder.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p10-08.`);
    if (selected.length >= N08_LIMITS.slots) {
      blocked.set(entry.key, `limit ${N08_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > N08_LIMITS.tileTriangles || next.lod1 > N08_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${N08_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${N08_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > N08_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${N08_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > N08_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > N08_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
