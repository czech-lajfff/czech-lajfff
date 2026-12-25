// Pravidla společného výběru R23 (Praha 5, oddíl p5-23).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { krovakBounds } from './projection.mjs';

export { tileWindow };

export const R23_TILES = Object.freeze([[-10, 10], [-9, 11], [-10, 11]]);
export const R23_FIRST_SLOT = 29632;
export const LOD1_MARGIN = 64;
export const R23_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-10/10', ['59-3']],
  ['-9/11', ['58-3', '58-4', '59-3', '59-4']],
  ['-10/11', ['59-3', '59-4']],
]);

// Obálky EPSG:5514 jsou z definic na origin/main v building-sheets.mjs.
const SHEET_EXTENTS = Object.freeze({
  '58-3': [-747515, -1048009, -744987, -1045976],
  '58-4': [-747507, -1050007, -744997, -1047981],
  '59-3': [-750014, -1048007, -747493, -1045989],
  '59-4': [-749837, -1050029, -747496, -1047958],
});

const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-23.`);
  return [...sheets];
}

/** Půdorys včetně stometrového soutěžního lemu musí celý ležet v obálkách listů dávky. */
export function footprintWithinSheets(points, tile, margin = 100) {
  if ((!Array.isArray(points) && !ArrayBuffer.isView(points)) || points.length < 6 || points.length % 2 ||
      !Array.from(points).every(Number.isFinite)) return false;
  const extents = sheetsFor(tile).map(sheet => SHEET_EXTENTS[sheet]);
  if (extents.some(extent => !extent)) return false;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  const box = krovakBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]);
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const east = (xs[x] + xs[x + 1]) / 2, north = (ys[y] + ys[y + 1]) / 2;
    if (!extents.some(e => east >= e[0] && east <= e[2] && north >= e[1] && north <= e[3])) return false;
  }
  return true;
}

/** Souvislé sloty od začátku bloku, ve schváleném pořadí dlaždic. */
export function assignSlots(entries) {
  const order = new Map(R23_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-23.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R23_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limity LOD0 a LOD1 jsou samostatné. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), perTile = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!R23_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-23.`);
    if (selected.length >= R23_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R23_LIMITS.slots} slotů bloku oddílu`); continue;
    }
    if ((perTile.get(tile) ?? 0) >= R23_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${R23_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R23_LIMITS.tileTriangles || next.lod1 > R23_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R23_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R23_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R23_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R23_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R23_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R23_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    perTile.set(tile, (perTile.get(tile) ?? 0) + 1);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
