// Čistá pravidla společného výběru C01 (dlaždice −11/8, −12/7 a −11/9; oddíl p13-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const C01_TILES = Object.freeze([[-11, 8], [-12, 7], [-11, 9]]);
export const C01_FIRST_SLOT = 46240;
export const LOD1_MARGIN = 64;
export const C01_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
// Test hotové geometrii odmítl u této budovy fasádu štítu vně obrysu OSM.
export const C01_WALL_REJECTIONS = new Map([
  [10983101, 'tests/unit/ipr-gables.test.ts: stěna IPR leží vně fasády (LOD0 index 801, LOD1 index 630); náhradní geometrie.'],
]);

const TILE_KEYS = new Set(C01_TILES.map(tile => `${tile[0]}/${tile[1]}`));
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const id = key(tile);
  if (!TILE_KEYS.has(id)) throw new Error(`Dlaždice ${id} nepatří oddílu p13-01.`);
  if (id === '-11/8' || id === '-11/9') return ['59-3'];
  return ['59-2', '59-3'];
}

/** Sloty v oddílu p13-01 začínají souvisle od 46240 a respektují pořadí dlaždic. */
export function assignSlots(entries) {
  const order = new Map(C01_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p13-01.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: C01_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají na každé dlaždici samostatný limit. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  const zero = { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_KEYS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p13-01.`);
    if (selected.length >= C01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${C01_LIMITS.slots} slotů oddílu`); continue;
    }
    const prev = levels.get(tile) ?? zero;
    const next = { lod0: prev.lod0 + entry.lod0Triangles, lod1: prev.lod1 + entry.lod1Triangles };
    if (next.lod0 > C01_LIMITS.tileTriangles || next.lod1 > C01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${C01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${C01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > C01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${C01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > C01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > C01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
