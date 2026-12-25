// Čistá pravidla společného výběru R03 (Praha 5, čtyři přidělené dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R03_TILES = Object.freeze([[-2, 5], [-6, 2], [-3, 5], [-5, 4]]);
export const R03_FIRST_SLOT = 24512;
export const LOD1_MARGIN = 64;
export const R03_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const TILE_KEYS = new Set(R03_TILES.map(tile => tile.join('/')));
const SHEETS = new Map([
  ['-2/5', ['57-2', '57-3']],
  ['-6/2', ['58-1', '58-2']],
  ['-3/5', ['57-2']],
  ['-5/4', ['57-2', '58-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const label = key(tile), sheets = SHEETS.get(label);
  if (!sheets) throw new Error(`Dlaždice ${label} nepatří oddílu p5-03.`);
  return [...sheets];
}

/** Obdélníkový půdorys v EPSG:5514 musí být celý pokrytý sjednocením obálek listů. */
export function boundsCoveredBySheetExtents(bounds, extents) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] > bounds[2] || bounds[1] > bounds[3] ||
      !Array.isArray(extents) || !extents.length || extents.some(extent =>
        !Array.isArray(extent) || extent.length !== 4 || !extent.every(Number.isFinite) ||
        extent[0] > extent[2] || extent[1] > extent[3])) {
    throw new Error('Neplatné obálky pro kontrolu pokrytí listů IPR.');
  }
  const xs = [...new Set([bounds[0], bounds[2], ...extents.flatMap(extent =>
    extent.filter(x => x > bounds[0] && x < bounds[2]))])].sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    const midpoint = (xs[i] + xs[i + 1]) / 2;
    const intervals = extents.filter(extent => extent[0] <= midpoint && extent[2] >= midpoint)
      .map(extent => [extent[1], extent[3]]).sort((a, b) => a[0] - b[0]);
    let coveredTo = bounds[1];
    for (const [minY, maxY] of intervals) {
      if (minY > coveredTo + 1e-6) break;
      coveredTo = Math.max(coveredTo, maxY);
      if (coveredTo >= bounds[3] - 1e-6) break;
    }
    if (coveredTo < bounds[3] - 1e-6) return false;
  }
  return true;
}

/** Sloty v oddílu p5-03 začínají souvisle od 24512. */
export function assignSlots(entries) {
  for (const entry of entries) if (!TILE_KEYS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-03.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: R03_FIRST_SLOT + i }));
}

/** Společný výběr podle přínosu/ceny; LOD0 a LOD1 mají oddělené limity dlaždice. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), tileTriangles = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!TILE_KEYS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-03.`);
    if (selected.length >= R03_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R03_LIMITS.slots} slotů oddílu`); continue;
    }
    const prev = tileTriangles.get(tile) ?? { lod0: 0, lod1: 0 };
    const nextLod0 = prev.lod0 + entry.lod0Triangles;
    const nextLod1 = prev.lod1 + entry.lod1Triangles;
    if (nextLod0 > R03_LIMITS.tileTriangles || nextLod1 > R03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R03_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${nextLod0}, ΔLOD1 ${nextLod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R03_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R03_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R03_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R03_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    tileTriangles.set(tile, { lod0: nextLod0, lod1: nextLod1 });
  }
  const triangles = new Map([...tileTriangles].map(([tile, t]) => [tile, { ...t, max: Math.max(t.lod0, t.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
