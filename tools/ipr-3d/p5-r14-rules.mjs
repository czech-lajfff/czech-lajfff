// Čistá pravidla společného výběru R14 (Praha 5, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R14_TILES = Object.freeze([[-9, 6], [-7, 8], [-3, 10], [-10, 5]]);
export const R14_FIRST_SLOT = 27328;
export const LOD1_MARGIN = 64;
export const R14_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_KEYS = new Set(R14_TILES.map(tile => tile.join('/')));
const SHEETS = new Map([
  ['-9/6', ['58-2', '58-3', '59-2', '59-3']],
  ['-7/8', ['58-3']],
  ['-3/10', ['57-3', '57-4', '58-3', '58-4']],
  ['-10/5', ['58-2', '59-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-14.`);
  return [...sheets];
}

/** Sloty v oddílu p5-14 začínají souvisle od 27328. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_KEYS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-14.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: R14_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají samostatný limit po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const lod0 = new Map(), lod1 = new Map(), objects = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_KEYS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-14.`);
    if (selected.length >= R14_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R14_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((objects.get(tile) ?? 0) >= R14_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R14_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const nextLod0 = (lod0.get(tile) ?? 0) + entry.lod0Triangles;
    const nextLod1 = (lod1.get(tile) ?? 0) + entry.lod1Triangles;
    if (nextLod0 > R14_LIMITS.tileTriangles || nextLod1 > R14_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R14_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R14_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, tile]) => (tile.objects ?? 0) > R14_LIMITS.objectsPerTile);
    if (overObjects) {
      blocked.set(entry.key, `limit ${R14_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R14_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R14_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R14_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R14_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    lod0.set(tile, nextLod0);
    lod1.set(tile, nextLod1);
    objects.set(tile, (objects.get(tile) ?? 0) + 1);
  }
  const triangles = new Map(R14_TILES.map(tile => {
    const label = key(tile), near = lod0.get(label) ?? 0, far = lod1.get(label) ?? 0;
    return [label, { lod0: near, lod1: far, max: Math.max(near, far) }];
  }));
  return { selected: assignSlots(selected), blocked, triangles };
}
