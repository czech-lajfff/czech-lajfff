// Čistá pravidla společného výběru M01 (Praha 4; oddíl p4-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { buildingSheetExtent } from './building-sheets.mjs';
import { krovakBounds } from './projection.mjs';

export { tileWindow };

export const M01_TILES = Object.freeze([[2, 5], [-1, 6], [0, 6], [3, 5]]);
export const M01_FIRST_SLOT = 36256;
export const M01_BOUNDARY_SHA256 = '75868d86e67fb77286f7cf1a3288714ecdbf596ef523ac4c3b5478976b0dee01';
export const LOD1_MARGIN = 64;
export const SHEET_COVERAGE_MARGIN_M = 100;
export const M01_LIMITS = Object.freeze({
  slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0,
});

const SHEETS = new Map([
  ['2/5', ['56-2', '56-3']],
  ['-1/6', ['57-2', '57-3']],
  ['0/6', ['57-2', '57-3']],
  ['3/5', ['56-2', '56-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-01.`);
  return [...sheets];
}

/** Pokryje-li sjednocení obálek celý obdélník, ověříme i hrany všech dílčích oblastí. */
export function rectangleCoveredByExtents(box, extents) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      box[0] >= box[2] || box[1] >= box[3] || !Array.isArray(extents)) {
    throw new Error('Neplatné obálky pro kontrolu listů IPR.');
  }
  if (!extents.length) return false;
  for (const extent of extents) if (!Array.isArray(extent) || extent.length !== 4 ||
      !extent.every(Number.isFinite) || extent[0] > extent[2] || extent[1] > extent[3]) {
    throw new Error('Neplatná obálka listu IPR.');
  }
  const cuts = (axis, end) => [...new Set([
    box[axis], box[end], ...extents.flatMap(extent => [extent[axis], extent[end]])
      .filter(value => value > box[axis] && value < box[end]),
  ])].sort((a, b) => a - b);
  const probes = values => values.flatMap((value, i) =>
    i + 1 < values.length ? [value, (value + values[i + 1]) / 2] : [value]);
  const xs = probes(cuts(0, 2)), ys = probes(cuts(1, 3));
  return xs.every(x => ys.every(y => extents.some(([x0, y0, x1, y1]) =>
    x >= x0 - 1e-6 && x <= x1 + 1e-6 && y >= y0 - 1e-6 && y <= y1 + 1e-6)));
}

/** Půdorys OSM včetně stometrového lemu musí celý ležet v obálkách vybraných listů. */
export function footprintCoveredBySheets(points, sheets, margin = SHEET_COVERAGE_MARGIN_M) {
  if (!points || !Number.isInteger(points.length) || points.length < 6 || points.length % 2 ||
      !Number.isFinite(margin) || margin < 0 || !Array.isArray(sheets) || !sheets.length) {
    throw new Error('Neplatný půdorys nebo výběr listů pro kontrolu pokrytí IPR.');
  }
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], z = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Neplatný bod půdorysu OSM.');
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const padded = krovakBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]);
  return rectangleCoveredByExtents(padded, sheets.map(buildingSheetExtent));
}

/** Sloty řadí dlaždice podle přidělení oddílu a budovy podle pořadí společného výběru. */
export function assignSlots(entries) {
  const order = new Map(M01_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-01.`);
  }
  if (entries.length > M01_LIMITS.slots) throw new Error('Blok slotů p4-01 je plný.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: M01_FIRST_SLOT + i }));
}

/**
 * Hladový společný výběr podle přínosu/ceny.
 * LOD0 a LOD1 mají samostatný limit; 64 trojúhelníků rezervujeme pro odchylku LOD1.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!M01_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-01.`);
    if (selected.length >= M01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M01_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= M01_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${M01_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > M01_LIMITS.tileTriangles || next.lod1 > M01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > M01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > M01_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > M01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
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
