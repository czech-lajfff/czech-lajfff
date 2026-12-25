// Čistá pravidla společného výběru R10 (Praha 5, oddíl p5-10).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R10_TILES = Object.freeze([[-9, 3], [-7, 6], [-8, 5], [-6, 7]]);
export const R10_FIRST_SLOT = 26304;
export const LOD1_MARGIN = 64;
export const R10_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_KEYS = new Set(R10_TILES.map(tile => `${tile[0]}/${tile[1]}`));
const key = tile => `${tile[0]}/${tile[1]}`;
const SHEETS = new Map([
  ['-9/3', ['58-1', '58-2', '59-1', '59-2']],
  ['-7/6', ['58-2', '58-3']],
  ['-8/5', ['58-2']],
  ['-6/7', ['58-2', '58-3']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-10.`);
  return [...sheets];
}

/** Zda celý obdélník (včetně případného lemu) leží v unii obálek mapových listů. */
export function withinSheetCoverage(box, extents) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      box[0] >= box[2] || box[1] >= box[3] || !Array.isArray(extents) || !extents.length ||
      extents.some(e => !Array.isArray(e) || e.length !== 4 || !e.every(Number.isFinite) || e[0] >= e[2] || e[1] >= e[3])) {
    throw new Error('Neplatná obálka listů IPR.');
  }
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  const inside = (x, y) => extents.some(e => x >= e[0] && x <= e[2] && y >= e[1] && y <= e[3]);
  for (const x of xs) for (const y of ys) if (!inside(x, y)) return false;
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    if (!inside((xs[x] + xs[x + 1]) / 2, (ys[y] + ys[y + 1]) / 2)) return false;
  }
  return true;
}

/** Sloty celého oddílu se přidělují souvisle od 26304 podle pořadí výběru. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_KEYS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-10.`);
  }
  if (entries.length > R10_LIMITS.slots) throw new Error('Blok slotů p5-10 26304–26559 nestačí.');
  return entries.map((entry, i) => ({ ...entry, slot: R10_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny napříč oddílem; limity se hlídají pro každou dlaždici zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const counts = new Map(), levels = new Map();
  for (const tile of R10_TILES) {
    const k = key(tile);
    counts.set(k, 0);
    levels.set(k, { lod0: 0, lod1: 0 });
  }
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_KEYS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-10.`);
    const count = counts.get(tile);
    if (count >= R10_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R10_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    if (selected.length >= R10_LIMITS.slots) {
      blocked.set(entry.key, 'konec bloku slotů 26304–26559'); continue;
    }
    const previous = levels.get(tile);
    const lod0 = previous.lod0 + entry.lod0Triangles;
    const lod1 = previous.lod1 + entry.lod1Triangles;
    if (lod0 > R10_LIMITS.tileTriangles || lod1 > R10_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R10_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R10_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R10_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R10_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R10_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R10_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    counts.set(tile, count + 1);
    levels.set(tile, { lod0, lod1 });
  }
  return { selected: assignSlots(selected), blocked,
    triangles: new Map([...levels].filter(([, sum]) => sum.lod0 || sum.lod1)
      .map(([tile, sum]) => [tile, { ...sum, max: Math.max(sum.lod0, sum.lod1) }])), counts };
}
