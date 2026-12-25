// Čistá pravidla společného výběru E02 (Praha-Lysolaje, oddíl plys-02).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const E02_TILES = Object.freeze([[-8, -9], [-9, -9], [-10, -9], [-9, -10]]);
export const E02_FIRST_SLOT = 41632;
export const E02_LAST_SLOT = 41887;
export const LOD1_MARGIN = 64;
export const E02_LIMITS = Object.freeze({ objectsPerTile: 128, slots: 256, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
export const E02_BOUNDARY_SHA256 = '5ae0c7b3f704c49ed5c089ada78ef04553ea37ea8826ff1778e029e7c0cb6c27';

const SHEETS = new Map(E02_TILES.map(tile => [`${tile[0]}/${tile[1]}`, ['28-8', '28-9']]));
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu plys-02.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle pořadí oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(E02_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu plys-02.`);
  }
  if (entries.length > E02_LIMITS.slots) throw new Error(`Výběr překročil blok ${E02_FIRST_SLOT}–${E02_LAST_SLOT}.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: E02_FIRST_SLOT + i }));
}

/** Hladový výběr napříč oddílem; limity objektů, BIN a trojúhelníků platí po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu plys-02.`);
    if (selected.length >= E02_LIMITS.slots) {
      blocked.set(entry.key, `limit bloku ${E02_LIMITS.slots} slotů (${E02_FIRST_SLOT}–${E02_LAST_SLOT})`); continue;
    }
    const objectCount = counts.get(tile) ?? 0;
    if (objectCount >= E02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${E02_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > E02_LIMITS.tileTriangles || next.lod1 > E02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${E02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${E02_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > E02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${E02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > E02_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > E02_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    counts.set(tile, objectCount + 1);
    levels.set(tile, next);
  }
  const triangles = new Map(E02_TILES.map(tile => {
    const name = key(tile), sums = levels.get(name) ?? { lod0: 0, lod1: 0 };
    return [name, { ...sums, max: Math.max(sums.lod0, sums.lod1) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles };
}
