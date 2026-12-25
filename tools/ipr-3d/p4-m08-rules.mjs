// Čistá pravidla společného výběru M08 (Praha 4, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M08_TILES = Object.freeze([[-1, 10], [0, 10], [4, 9], [-2, 10]]);
export const M08_FIRST_SLOT = 40352;
export const LOD1_MARGIN = 64;
export const M08_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_KEYS = new Map(M08_TILES.map((tile, index) => [`${tile[0]}/${tile[1]}`, index]));
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const tileKey = key(tile);
  if (!TILE_KEYS.has(tileKey)) throw new Error(`Dlaždice ${tileKey} nepatří oddílu p4-08.`);
  if (tile[0] === 4 && tile[1] === 9) return ['56-3', '56-4'];
  return ['57-3', '57-4'];
}

/** Sloty řadíme do bloku souvisle podle pořadí dlaždic a výběru. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_KEYS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-08.`);
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => TILE_KEYS.get(key(a.entry.tile)) - TILE_KEYS.get(key(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: M08_FIRST_SLOT + index }));
}

/** Hladový výběr přes celý oddíl; limity trojúhelníků platí samostatně pro každý LOD a dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_KEYS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-08.`);
    if (selected.length >= M08_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M08_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > M08_LIMITS.tileTriangles || next.lod1 > M08_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M08_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M08_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > M08_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M08_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > M08_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M08_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile,
    { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
