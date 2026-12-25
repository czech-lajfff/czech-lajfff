// Čistá pravidla společného výběru R16 (Praha 5; oddíl p5-16).
import { buildingSheetExtent } from './building-sheets.mjs';
import { krovakBounds } from './projection.mjs';
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R16_TILES = Object.freeze([[-8, 8], [-11, 4], [-5, 10], [-10, 6]]);
export const R16_FIRST_SLOT = 27840;
export const LOD1_MARGIN = 64;
export const R16_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-8/8', ['58-3', '59-3']],
  ['-11/4', ['59-2']],
  ['-5/10', ['58-3', '58-4']],
  ['-10/6', ['59-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-16.`);
  return [...sheets];
}

const probes = cuts => cuts.flatMap((value, index) =>
  index + 1 < cuts.length ? [value, (value + cuts[index + 1]) / 2] : [value]);

/** Celý obdélník musí být pokryt sjednocením obálek povolených listů. */
export function rectangleCoveredBySheets(box, sheets) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) || box[0] > box[2] || box[1] > box[3] ||
      !Array.isArray(sheets) || !sheets.length) throw new Error('Neplatný obdélník nebo prázdná sada listů IPR.');
  const extents = sheets.map(buildingSheetExtent);
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  const xSamples = probes(xs), ySamples = probes(ys);
  return xSamples.every(x => ySamples.every(y =>
    extents.some(e => x >= e[0] && x <= e[2] && y >= e[1] && y <= e[3])));
}

/** Obálka půdorysu rozšířená o 100 m musí celá ležet v obálkách listů dávky. */
export function footprintWithinSheets(points, sheets, margin = 100) {
  if ((!Array.isArray(points) && !ArrayBuffer.isView(points)) || points.length < 6 || points.length % 2 ||
      !Array.from(points).every(Number.isFinite) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatný půdorys nebo lem pro kontrolu listů IPR.');
  }
  const coordinates = Array.from(points);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < coordinates.length; i += 2) {
    box[0] = Math.min(box[0], coordinates[i]); box[1] = Math.min(box[1], coordinates[i + 1]);
    box[2] = Math.max(box[2], coordinates[i]); box[3] = Math.max(box[3], coordinates[i + 1]);
  }
  return rectangleCoveredBySheets(krovakBounds([box[0] - margin, box[1] - margin,
    box[2] + margin, box[3] + margin]), sheets);
}

/** Sloty řadí dlaždice podle přidělení oddílu a uvnitř podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(R16_TILES.map((tile, i) => [key(tile), i]));
  const counts = new Map();
  for (const entry of entries) {
    const tile = key(entry.tile);
    if (!order.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-16.`);
    const count = (counts.get(tile) ?? 0) + 1;
    if (count > R16_LIMITS.tileObjects) throw new Error(`Dlaždice ${tile} překračuje 128 objektů.`);
    counts.set(tile, count);
  }
  if (entries.length > R16_LIMITS.slots) throw new Error('Oddíl p5-16 překračuje blok 256 slotů.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R16_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 i LOD1 mají vlastní limit na dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!R16_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-16.`);
    if (selected.length >= R16_LIMITS.slots) {
      blocked.set(entry.key, 'limit 256 slotů oddílu'); continue;
    }
    if ((counts.get(tile) ?? 0) >= R16_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit 128 objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R16_LIMITS.tileTriangles || next.lod1 > R16_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +2 000 tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 64, strop 1936)`); continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > R16_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit 128 objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R16_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit 8 fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R16_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R16_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
