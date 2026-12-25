// Čistá pravidla společného výběru Q06 (Praha 6, čtyři dlaždice; oddíl p6-06).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { buildingSheetExtent } from './building-sheets.mjs';
import { krovakBounds } from './projection.mjs';

export { tileWindow };

export const Q06_TILES = Object.freeze([[-7, -3], [-5, -6], [-6, -5], [-4, -7]]);
export const Q06_FIRST_SLOT = 31280;
export const LOD1_MARGIN = 64;
export const Q06_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-7/-3', ['58-0']],
  ['-5/-6', ['27-9', '28-9', '57-0', '58-0']],
  ['-6/-5', ['27-9', '28-9', '57-0', '58-0']],
  ['-4/-7', ['27-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-06.`);
  return [...sheets];
}

/** Obálka půdorysu s 100m lemem musí ležet celá ve sjednocení obálek uvedených listů. */
export function footprintWithinSheets(points, sheets, margin = 100) {
  if ((!Array.isArray(points) && !ArrayBuffer.isView(points)) || points.length < 6 || points.length % 2 ||
      !Number.isFinite(margin) || margin < 0 || !sheets.length) return false;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], z = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const box = krovakBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]);
  const extents = sheets.map(buildingSheetExtent);
  // Rozsekej obdélník na buňky podle všech hran listů a ověř každou buňku.
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [e[0], e[2]]).filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...extents.flatMap(e => [e[1], e[3]]).filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const cx = (xs[x] + xs[x + 1]) / 2, cy = (ys[y] + ys[y + 1]) / 2;
    if (!extents.some(e => cx >= e[0] && cx <= e[2] && cy >= e[1] && cy <= e[3])) return false;
  }
  return true;
}

/** Souvislé sloty podle pořadí dlaždic oddílu a pořadí společného výběru v dlaždici. */
export function assignSlots(entries) {
  const order = new Map(Q06_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-06.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q06_FIRST_SLOT + i }));
}

/** Výběr greedy podle přínosu/ceny; každá dlaždice má vlastní oba limity LOD. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!Q06_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-06.`);
    if (selected.length >= Q06_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q06_LIMITS.slots} slotů oddílu`); continue;
    }
    if (selected.filter(row => key(row.tile) === tile).length >= Q06_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${Q06_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q06_LIMITS.tileTriangles || next.lod1 > Q06_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q06_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q06_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > Q06_LIMITS.tileObjects);
    if (overObjects) { blocked.set(entry.key, `limit ${Q06_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q06_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q06_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q06_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q06_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
