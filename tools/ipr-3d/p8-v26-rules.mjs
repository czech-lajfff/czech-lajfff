// Čistá pravidla společného výběru V26 (Praha 8, oddíl p8-26).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V26_TILES = Object.freeze([[6, -9], [-3, -10], [8, -11], [2, -10]]);
export const V26_FIRST_SLOT = 20840;
export const LOD1_MARGIN = 64;
export const V26_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['6/-9', ['25-9']],
  ['-3/-10', ['27-8', '27-9']],
  ['8/-11', ['24-9', '25-8', '25-9']],
  ['2/-10', ['26-9']],
]);
// Obálky hlaviček SHP EPSG:5514 v původních definicích building-sheets.mjs.
// Kopie je pouze pro inventuru: shared building-sheets.mjs se nemění.
const SHEET_EXTENTS = Object.freeze({
  '24-9': [-737510, -1040028, -734974, -1037989],
  '25-9': [-740012, -1040007, -737490, -1037991],
  '26-9': [-742513, -1040008, -739982, -1037960],
  '27-9': [-745014, -1040060, -742490, -1037968],
  '25-8': [-740049, -1038012, -737481, -1036036],
  '27-8': [-745017, -1038022, -742488, -1036103],
});
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-26.`);
  return [...sheets];
}

/** Je bbox z EPSG:5514 celý uvnitř sjednocení uvedených obálek IPR? */
export function sheetBoundsCover(bounds, sheets) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] > bounds[2] || bounds[1] > bounds[3] || !Array.isArray(sheets) || !sheets.length) return false;
  const extents = sheets.map(sheet => SHEET_EXTENTS[sheet]);
  if (extents.some(extent => !extent)) return false;
  const yCuts = [...new Set([bounds[1], bounds[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > bounds[1] && y < bounds[3])])].sort((a, b) => a - b);
  const bands = yCuts.length === 1 ? [[yCuts[0], yCuts[0]]] : yCuts.slice(0, -1).map((y, i) => [y, yCuts[i + 1]]);
  return bands.every(([y0, y1]) => {
    const y = (y0 + y1) / 2;
    const intervals = extents.filter(e => e[1] <= y + 1e-6 && e[3] >= y - 1e-6 &&
      e[0] <= bounds[2] && e[2] >= bounds[0]).map(e => [Math.max(e[0], bounds[0]), Math.min(e[2], bounds[2])])
      .sort((a, b) => a[0] - b[0]);
    let covered = bounds[0];
    for (const [left, right] of intervals) {
      if (left > covered + 1e-6) return false;
      covered = Math.max(covered, right);
      if (covered >= bounds[2] - 1e-6) return true;
    }
    return covered >= bounds[2] - 1e-6;
  });
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V26_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-26.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V26_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají oddělené stropy. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V26_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-26.`);
    if (selected.length >= V26_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V26_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V26_LIMITS.tileTriangles || next.lod1 > V26_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V26_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V26_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V26_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V26_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V26_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V26_LIMITS.partGzip) {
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
