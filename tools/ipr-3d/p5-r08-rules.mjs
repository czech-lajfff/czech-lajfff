// Čistá pravidla společného výběru proudu R08 (Praha 5, oddíl p5-08).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R08_TILES = Object.freeze([
  Object.freeze([-4, 7]), Object.freeze([-7, 5]), Object.freeze([-6, 6]), Object.freeze([-2, 8]),
]);
export const R08_FIRST_SLOT = 25792;
export const LOD1_MARGIN = 64;
export const R08_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-4/7', ['57-3', '58-3']],
  ['-7/5', ['58-2']],
  ['-6/6', ['58-2', '58-3']],
  ['-2/8', ['57-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-08.`);
  return [...sheets];
}

/** True only when the target rectangle is fully covered by the union of sheet rectangles. */
export function boundsCoveredByUnion(bounds, extents) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] >= bounds[2] || bounds[1] >= bounds[3] || !Array.isArray(extents) || !extents.length) return false;
  const [minX, minZ, maxX, maxZ] = bounds;
  const epsilon = 1e-7;
  const relevant = extents.filter(box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) &&
    box[0] < box[2] && box[1] < box[3] && box[0] < maxX && box[2] > minX && box[1] < maxZ && box[3] > minZ);
  const breaks = new Set([minX, maxX]);
  for (const box of relevant) {
    breaks.add(Math.max(minX, box[0]));
    breaks.add(Math.min(maxX, box[2]));
  }
  const xs = [...breaks].sort((a, b) => a - b);
  for (let i = 1; i < xs.length; i++) {
    const left = xs[i - 1], right = xs[i];
    if (right - left <= epsilon) continue;
    const middle = (left + right) / 2;
    const intervals = relevant.filter(box => box[0] <= middle && box[2] >= middle)
      .map(box => [Math.max(minZ, box[1]), Math.min(maxZ, box[3])]).sort((a, b) => a[0] - b[0]);
    let coveredTo = minZ;
    for (const [start, end] of intervals) {
      if (start > coveredTo + epsilon) return false;
      coveredTo = Math.max(coveredTo, end);
      if (coveredTo >= maxZ - epsilon) break;
    }
    if (coveredTo < maxZ - epsilon) return false;
  }
  return xs.length >= 2;
}

/** Sloty řadí dlaždice podle přidělení oddílu, uvnitř dlaždice dle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(R08_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-08.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R08_FIRST_SLOT + i }));
}

/** Hladový výběr společný pro celý oddíl; LOD0 a LOD1 mají samostatný limit. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const levels = new Map(R08_TILES.map(tile => [key(tile), { lod0: 0, lod1: 0 }]));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!levels.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-08.`);
    if (selected.length >= R08_LIMITS.slots) {
      blocked.set(entry.key, `limit ${R08_LIMITS.slots} slotů oddílu`);
      continue;
    }

    const current = levels.get(tile);
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R08_LIMITS.tileTriangles || next.lod1 > R08_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R08_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, ` +
        `strop ${R08_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }

    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > R08_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R08_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} ` +
        `(${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > R08_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > R08_LIMITS.partGzip) {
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
