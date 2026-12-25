// Čistá pravidla společného výběru Q16 (Praha 6; oddíl p6-16).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { krovakBounds } from './projection.mjs';
import { buildingSheetExtent } from './building-sheets.mjs';
export { tileWindow };

export const Q16_TILES = Object.freeze([[-5, -10], [-10, -5], [-11, -1], [-11, 0]]);
export const Q16_FIRST_SLOT = 33840;
export const Q16_SLOT_BLOCK = Object.freeze([33840, 34095]);
export const LOD1_MARGIN = 64;
export const Q16_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const key = tile => `${tile[0]}/${tile[1]}`;
const TILE_ORDER = new Map(Q16_TILES.map((tile, index) => [key(tile), index]));
const SHEETS = new Map([
  ['-5/-10', ['27-8', '27-9']],
  ['-10/-5', ['28-9', '29-9', '58-0', '59-0']],
  ['-11/-1', ['59-0', '59-1']],
  ['-11/0', ['59-1']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-16.`);
  return [...sheets];
}

/** Půdorys s lemem 100 m musí být celý uvnitř sjednocení obálek uvedených listů. */
export function footprintWithinSheets(points, tile, margin = 100) {
  if ((!Array.isArray(points) && !ArrayBuffer.isView(points)) || points.length < 6 || points.length % 2 !== 0 ||
      !Number.isFinite(margin) || margin < 0) throw new Error('Neplatný půdorys nebo lem listů IPR.');
  const sheets = sheetsFor(tile).map(buildingSheetExtent);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], z = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Neplatný bod půdorysu OSM.');
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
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

/** Sloty řadí dlaždice podle přidělení Q16 a v rámci dlaždice podle výběru. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_ORDER.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-16.`);
  }
  if (entries.length > Q16_SLOT_BLOCK[1] - Q16_SLOT_BLOCK[0] + 1) {
    throw new Error('Blok slotů Q16 33840–34095 je vyčerpán.');
  }
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => TILE_ORDER.get(key(a.entry.tile)) - TILE_ORDER.get(key(b.entry.tile)) || a.index - b.index)
    .map(({ entry }, index) => ({ ...entry, slot: Q16_FIRST_SLOT + index }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají oddělený limit pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_ORDER.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-16.`);
    if (selected.length >= Q16_LIMITS.slots) {
      blocked.set(entry.key, 'konec bloku slotů Q16 33840–34095');
      continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= Q16_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q16_LIMITS.objectsPerTile} objektů dlaždice ${tile}`);
      continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q16_LIMITS.tileTriangles || next.lod1 > Q16_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q16_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q16_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > Q16_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q16_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > Q16_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q16_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    counts.set(tile, count + 1);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
