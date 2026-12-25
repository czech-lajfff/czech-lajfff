// Čistá pravidla společného výběru R21 (Praha 5, oddíl p5-21).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };
export const LOD1_MARGIN = 64;

export const R21_TILES = Object.freeze([[-9, 9], [-6, 11], [-11, 7], [-12, 6]]);
export const R21_FIRST_SLOT = 29120;
export const R21_LAST_SLOT = 29375;
export const R21_SHEET_MARGIN_M = 100;
export const R21_LIMITS = Object.freeze({ objectsPerTile: 128, slotCount: 256, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-9/9', ['58-3', '59-3']],
  ['-6/11', ['58-3', '58-4']],
  ['-11/7', ['59-2', '59-3']],
  ['-12/6', ['59-2']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

/** Ověří, že celé obdélníkové okno leží v sjednocení obálek listů EPSG:5514. */
export function coveredBySheetEnvelopes(box, envelopes) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      box[0] >= box[2] || box[1] >= box[3] || !Array.isArray(envelopes)) return false;
  const xs = [box[0], box[2]];
  for (const envelope of envelopes) if (Array.isArray(envelope) && envelope.length === 4) {
    for (const x of [envelope[0], envelope[2]]) if (Number.isFinite(x) && x > box[0] && x < box[2]) xs.push(x);
  }
  const breakpoints = [...new Set(xs)].sort((a, b) => a - b);
  const coveredAt = x => {
    const intervals = envelopes.filter(e => Array.isArray(e) && e.length === 4 && e.every(Number.isFinite) &&
      e[0] <= x && e[2] >= x && e[1] <= box[3] && e[3] >= box[1])
      .map(e => [Math.max(box[1], e[1]), Math.min(box[3], e[3])])
      .sort((a, b) => a[0] - b[0]);
    let end = box[1];
    for (const [low, high] of intervals) {
      if (low > end + 1e-8) return false;
      end = Math.max(end, high);
      if (end >= box[3] - 1e-8) return true;
    }
    return end >= box[3] - 1e-8;
  };
  for (let i = 0; i < breakpoints.length; i++) {
    if (!coveredAt(breakpoints[i])) return false;
    if (i < breakpoints.length - 1 && !coveredAt((breakpoints[i] + breakpoints[i + 1]) / 2)) return false;
  }
  return true;
}

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p5-21.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení R21 a uvnitř dlaždice podle výběru. */
export function assignSlots(entries) {
  const order = new Map(R21_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p5-21.`);
  }
  if (entries.length > R21_LIMITS.slotCount) throw new Error('Překročen slotový blok R21 29120–29375.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R21_FIRST_SLOT + i }));
}

/** Výběr napříč oddílem; LOD0 i LOD1 se omezují zvlášť, LOD1 s rezervou 64 tris. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!R21_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-21.`);
    const count = counts.get(tile) ?? 0;
    if (count >= R21_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${R21_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    if (selected.length >= R21_LIMITS.slotCount) {
      blocked.set(entry.key, `konec slotového bloku R21 ${R21_FIRST_SLOT}–${R21_LAST_SLOT}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R21_LIMITS.tileTriangles ||
        next.lod1 > R21_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R21_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R21_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > R21_LIMITS.objectsPerTile);
    if (overObjects) {
      blocked.set(entry.key, `limit ${R21_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > R21_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R21_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > R21_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R21_LIMITS.partGzip) {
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
