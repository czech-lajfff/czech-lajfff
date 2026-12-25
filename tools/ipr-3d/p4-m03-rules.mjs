// Čistá pravidla společného výběru M03 (Praha 4, oddíl p4-03).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M03_TILES = Object.freeze([[0, 7], [1, 7], [2, 7], [4, 6]]);
export const M03_FIRST_SLOT = 37280;
export const SLOT_BLOCK_SIZE = 256;
export const LOD1_MARGIN = 64;
export const M03_LIMITS = Object.freeze({ slots: SLOT_BLOCK_SIZE, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_BY_KEY = new Map(M03_TILES.map((tile, index) => [`${tile[0]}/${tile[1]}`, index]));
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const label = key(tile);
  const index = TILE_BY_KEY.get(label);
  if (index === undefined) throw new Error(`Dlaždice ${label} nepatří oddílu p4-03.`);
  return [['57-3'], ['56-3', '57-3'], ['56-3', '57-3'], ['56-3']][index];
}

/** Sloty v oddílu p4-03 jsou souvislé; nejprve podle pořadí dlaždic, potom vstupu. */
export function assignSlots(entries) {
  if (entries.length > M03_LIMITS.slots) throw new Error(`Proud M03 překročil blok ${M03_LIMITS.slots} slotů.`);
  const ordered = entries.map((entry, index) => {
    const tileIndex = TILE_BY_KEY.get(key(entry.tile));
    if (tileIndex === undefined) throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-03.`);
    return { entry, index, tileIndex };
  }).sort((a, b) => a.tileIndex - b.tileIndex || a.index - b.index);
  return ordered.map(({ entry }, index) => ({ ...entry, slot: M03_FIRST_SLOT + index }));
}

/** Hladový výběr podle přínosu/ceny napříč všemi dlaždicemi oddílu. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(M03_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_BY_KEY.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-03.`);
    if (selected.length >= M03_LIMITS.slots) {
      blocked.set(entry.key, `konec bloku ${M03_FIRST_SLOT}–${M03_FIRST_SLOT + SLOT_BLOCK_SIZE - 1}`);
      continue;
    }
    if (selected.filter(row => key(row.tile) === tile).length >= M03_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${M03_LIMITS.objectsPerTile} objektů dlaždice ${tile}`);
      continue;
    }
    const current = levels.get(tile);
    const nextLod0 = current.lod0 + entry.lod0Triangles;
    const nextLod1 = current.lod1 + entry.lod1Triangles;
    if (nextLod0 > M03_LIMITS.tileTriangles || nextLod1 > M03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M03_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M03_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > M03_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > M03_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > M03_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    levels.set(tile, { lod0: nextLod0, lod1: nextLod1 });
  }
  const triangles = new Map(M03_TILES.map(tile => {
    const label = key(tile), { lod0, lod1 } = levels.get(label);
    return [label, { lod0, lod1, max: Math.max(lod0, lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles };
}
