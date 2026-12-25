// Čistá pravidla výběru I01 (Praha 18, dlaždice 11/−10 a 11/−11; oddíl p18-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { krovakBounds } from './projection.mjs';
import { buildingSheetExtent } from './building-sheets.mjs';

export { tileWindow };

export const P18_I01_TILES = Object.freeze([[11, -10], [11, -11]]);
export const P18_I01_FIRST_SLOT = 47008;
export const LOD1_MARGIN = 64;
export const P18_I01_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const tileKey = tile => `${tile[0]}/${tile[1]}`;
const ORDER = new Map(P18_I01_TILES.map((tile, i) => [tileKey(tile), i]));

/** Úplná sada listů pro okno dlaždice včetně 100m lemu. */
export function sheetsFor(tile) {
  if (!ORDER.has(tileKey(tile))) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p18-01.`);
  return ['24-9'];
}

function rectangleCovered(bounds, rectangles) {
  if (!rectangles.length || rectangles.some(rectangle => !rectangle)) return false;
  const xs = [...new Set([bounds[0], bounds[2], ...rectangles.flatMap(rectangle => [rectangle[0], rectangle[2]])
    .filter(x => x > bounds[0] && x < bounds[2])])].sort((a, b) => a - b);
  const ys = [...new Set([bounds[1], bounds[3], ...rectangles.flatMap(rectangle => [rectangle[1], rectangle[3]])
    .filter(y => y > bounds[1] && y < bounds[3])])].sort((a, b) => a - b);
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const cx = (xs[x] + xs[x + 1]) / 2, cy = (ys[y] + ys[y + 1]) / 2;
    if (!rectangles.some(rectangle => cx >= rectangle[0] && cx <= rectangle[2] &&
        cy >= rectangle[1] && cy <= rectangle[3])) return false;
  }
  return true;
}

/** Celý obal půdorysu včetně 100m lemu musí ležet v obálkách vybraných listů. */
export function footprintWithinSheets(points, sheets, margin = 100) {
  if ((!Array.isArray(points) && !ArrayBuffer.isView(points)) || points.length < 6 || points.length % 2 ||
      !Number.isFinite(margin) || margin < 0) return false;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], z = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const bounds = krovakBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]);
  return rectangleCovered(bounds, sheets.map(buildingSheetExtent));
}

/** Souvislé sloty oddílu od 47008, nejprve podle pořadí přidělených dlaždic. */
export function assignSlots(entries) {
  for (const entry of entries) if (!ORDER.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p18-01.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => ORDER.get(tileKey(a.entry.tile)) - ORDER.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: P18_I01_FIRST_SLOT + i }));
}

/** Hladový výběr společný pro oddíl; ΔLOD0 a ΔLOD1 mají nezávislý rozpočet. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = tileKey(entry.tile);
    if (!ORDER.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p18-01.`);
    if (selected.length >= P18_I01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${P18_I01_LIMITS.slots} slotů oddílu`);
      continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P18_I01_LIMITS.tileTriangles ||
        next.lod1 > P18_I01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${P18_I01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, ` +
        `strop ${P18_I01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > P18_I01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${P18_I01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} ` +
        `(${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > P18_I01_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > P18_I01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
