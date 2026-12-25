// Čistá pravidla společného výběru V27 (Praha 7 a 8; oddíl p8-27).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { krovakBounds } from './projection.mjs';

export { tileWindow };

export const V27_TILES = Object.freeze([[3, -10], [8, -8], [0, -11], [1, -8]]);
export const V27_FIRST_SLOT = 21096;
export const LOD1_MARGIN = 64;
export const V27_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['3/-10', ['26-9']],
  ['8/-8', ['25-9', '54-0', '55-0']],
  ['0/-11', ['26-8', '26-9']],
  ['1/-8', ['26-9']],
]);
// Obálky EPSG:5514 z definic na origin/main; jen pro kontrolu, že půdorys
// rozšířený o 100 m leží v datech zdrojů uvedených v dávce.
const SHEET_EXTENTS = Object.freeze({
  '25-9': [-740012, -1040007, -737490, -1037991],
  '26-8': [-742509, -1038012, -739989, -1035994],
  '26-9': [-742513, -1040008, -739982, -1037960],
  '54-0': [-737759, -1042020, -734980, -1039991],
  '55-0': [-740036, -1042040, -737484, -1039989],
});
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-27.`);
  return [...sheets];
}

/** Půdorys včetně 100m soutěžního lemu musí být celý uvnitř obálek vybraných listů. */
export function footprintWithinSheets(points, tile, margin = 100) {
  const sheets = sheetsFor(tile).map(sheet => SHEET_EXTENTS[sheet]);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  const box = krovakBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]);
  const xs = [...new Set([box[0], box[2], ...sheets.flatMap(s => [s[0], s[2]])
    .filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...sheets.flatMap(s => [s[1], s[3]])
    .filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const east = (xs[x] + xs[x + 1]) / 2, north = (ys[y] + ys[y + 1]) / 2;
    if (!sheets.some(s => east >= s[0] && east <= s[2] && north >= s[1] && north <= s[3])) return false;
  }
  return true;
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V27_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-27.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V27_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají samostatný strop. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V27_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-27.`);
    if (selected.length >= V27_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V27_LIMITS.slots} slotů bloku oddílu`); continue;
    }
    if (selected.filter(row => key(row.tile) === tile).length >= V27_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${V27_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V27_LIMITS.tileTriangles ||
        next.lod1 > V27_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V27_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V27_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V27_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V27_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V27_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V27_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
