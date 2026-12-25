// Čistá pravidla společného výběru M05 (Praha 4, dlaždice 4/7, 2/8, 3/8, 5/7).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M05_TILES = Object.freeze([[4, 7], [2, 8], [3, 8], [5, 7]]);
export const M05_FIRST_SLOT = 38304;
export const LOD1_MARGIN = 64;
export const M05_LIMITS = Object.freeze({ objectsPerTile: 128, slots: 256, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_KEYS = new Set(M05_TILES.map(tile => `${tile[0]}/${tile[1]}`));
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const label = key(tile);
  if (!TILE_KEYS.has(label)) throw new Error(`Dlaždice ${label} nepatří oddílu p4-05.`);
  return label === '2/8' ? ['56-3', '57-3'] : ['56-3'];
}

/** Sloty oddílu p4-05 jsou souvislé od 38304. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_KEYS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-05.`);
  }
  if (entries.length > M05_LIMITS.slots) throw new Error(`Oddíl p4-05 překročil blok 256 slotů.`);
  return entries.map((entry, i) => ({ ...entry, slot: M05_FIRST_SLOT + i }));
}

/** Výběr napříč oddílem; limity objektů, trojúhelníků a BIN se uplatní po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const totals = new Map(M05_TILES.map(tile => [key(tile), { objects: 0, lod0: 0, lod1: 0 }]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile), total = totals.get(tile);
    if (!total) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-05.`);
    if (selected.length >= M05_LIMITS.slots) {
      blocked.set(entry.key, 'limit 256 slotů oddílu p4-05'); continue;
    }
    if (total.objects >= M05_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${M05_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const nextLod0 = total.lod0 + entry.lod0Triangles;
    const nextLod1 = total.lod1 + entry.lod1Triangles;
    if (nextLod0 > M05_LIMITS.tileTriangles || nextLod1 > M05_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M05_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M05_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > M05_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M05_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > M05_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M05_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    total.objects++;
    total.lod0 = nextLod0;
    total.lod1 = nextLod1;
  }
  const triangles = new Map([...totals].filter(([, t]) => t.objects).map(([tile, t]) =>
    [tile, { objects: t.objects, lod0: t.lod0, lod1: t.lod1, max: Math.max(t.lod0, t.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
