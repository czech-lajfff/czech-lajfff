// Čistá pravidla společného výběru U05 (dlaždice 4/−4, 4/−3; oddíl p7-05).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };
export const U05_TILES = Object.freeze([[4, -4], [4, -3]]);
export const U05_FIRST_SLOT = 11024;
export const U05_LOD1_MARGIN = 64;
export const U05_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

// Rozsahy listů v EPSG:5514 jsou převzaté beze změny z building-sheets.mjs.
// Nejde o nové definice listů, pouze o konzervativní kontrolu dostupnosti pro budovy.
const SHEET_EXTENTS = Object.freeze({
  '55-0': [-740036, -1042040, -737484, -1039989],
  '56-0': [-742508, -1042035, -739991, -1039998],
  '56-1': [-742542, -1044023, -739987, -1041975],
});
const key = tile => `${tile[0]}/${tile[1]}`;
const sheetList = new Map([
  ['4/-4', ['55-0', '56-0', '56-1']],
  ['4/-3', ['55-0', '56-0', '56-1']],
]);

export function sheetsFor(tile) {
  const sheets = sheetList.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p7-05.`);
  return [...sheets];
}

/** Ověří, že celý obdélník (včetně hran) pokrývá sjednocení obálek listů. */
function coveredByRectangles(bounds, extents) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] > bounds[2] || bounds[1] > bounds[3]) return false;
  if (!extents.length || extents.some(extent => !extent)) return false;
  const xs = [...new Set([bounds[0], bounds[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > bounds[0] && x < bounds[2])])].sort((a, b) => a - b);
  const ys = [...new Set([bounds[1], bounds[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > bounds[1] && y < bounds[3])])].sort((a, b) => a - b);
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const cx = (xs[x] + xs[x + 1]) / 2, cy = (ys[y] + ys[y + 1]) / 2;
    if (!extents.some(e => cx >= e[0] && cx <= e[2] && cy >= e[1] && cy <= e[3])) return false;
  }
  return true;
}

export function coveredBySheetEnvelopes(bounds, sheets) {
  return coveredByRectangles(bounds, sheets.map(sheet => SHEET_EXTENTS[sheet]));
}

/** Každá střecha dostává 100m lem a musí celý zůstat v obálkách dostupných listů. */
export function footprintWithinSheets(krovakBounds, points, sheets, margin = 100) {
  if ((!Array.isArray(points) && !ArrayBuffer.isView(points)) || points.length < 6 || points.length % 2 ||
      !Number.isFinite(margin) || margin < 0) return false;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], z = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const box = krovakBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]);
  return coveredByRectangles(box, sheets.map(sheet => SHEET_EXTENTS[sheet]));
}

/** Souvislé sloty v pořadí dlaždic oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(U05_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p7-05.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: U05_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny napříč oddílem; LOD0 a LOD1 se limitují zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!U05_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p7-05.`);
    if (selected.length >= U05_LIMITS.slots) {
      blocked.set(entry.key, `limit ${U05_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > U05_LIMITS.tileTriangles ||
        next.lod1 > U05_LIMITS.tileTriangles - U05_LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${U05_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${U05_LOD1_MARGIN}, strop ${U05_LIMITS.tileTriangles - U05_LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > U05_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${U05_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > U05_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > U05_LIMITS.partGzip) {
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
