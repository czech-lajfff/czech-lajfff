// Čistá pravidla společného výběru H01 (Praha-Troja, oddíl ptroja-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const H01_TILES = Object.freeze([[-1, -7], [0, -7], [-2, -7], [-3, -7]]);
export const H01_FIRST_SLOT = 36512;
export const LOD1_MARGIN = 64;
export const H01_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_ORDER = new Map(H01_TILES.map((tile, index) => [`${tile[0]}/${tile[1]}`, index]));
const key = tile => `${tile[0]}/${tile[1]}`;

const SHEETS = new Map([
  ['-1/-7', ['26-9', '27-9', '56-0', '57-0']],
  ['0/-7', ['26-9', '27-9', '56-0', '57-0']],
  ['-2/-7', ['27-9', '57-0']],
  ['-3/-7', ['27-9', '57-0']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu ptroja-01.`);
  return [...sheets];
}

/** Sloty nárokují výhradně H01 a řadí se podle přidělení dlaždic a pořadí výběru. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu ptroja-01.`);
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => TILE_ORDER.get(key(a.entry.tile)) - TILE_ORDER.get(key(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: H01_FIRST_SLOT + index }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají na každé dlaždici samostatný limit. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), objectsPerTile = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_ORDER.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu ptroja-01.`);
    if (selected.length >= H01_LIMITS.slots) {
      blocked.set(entry.key, `konec bloku 36512–36767; limit ${H01_LIMITS.slots} slotů`); continue;
    }
    const objectCount = objectsPerTile.get(tile) ?? 0;
    if (objectCount >= H01_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${H01_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > H01_LIMITS.tileTriangles || next.lod1 > H01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${H01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${H01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > H01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${H01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > H01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > H01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectsPerTile.set(tile, objectCount + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
