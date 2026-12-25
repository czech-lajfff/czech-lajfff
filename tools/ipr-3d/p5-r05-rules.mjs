// Čistá pravidla inventury R05 (Praha 5, oddíl p5-05).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const R05_TILES = Object.freeze([[-3, 6], [-6, 4], [-5, 5], [-7, 3]]);
export const R05_FIRST_SLOT = 25024;
export const R05_SLOT_COUNT = 256;
export const LOD1_MARGIN = 64;
export const R05_LIMITS = Object.freeze({ perTileSlots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-3/6', ['57-2', '57-3']],
  ['-6/4', ['58-2']],
  ['-5/5', ['57-2', '58-2']],
  ['-7/3', ['58-1', '58-2']],
]);
const tileKey = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(tileKey(tile));
  if (!sheets) throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p5-05.`);
  return [...sheets];
}

/** Přidělí souvislé sloty od začátku bloku, v pevném pořadí dlaždic oddílu. */
export function assignSlots(entries) {
  const order = new Map(R05_TILES.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) if (!order.has(tileKey(entry.tile))) {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p5-05.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: R05_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 zvlášť, po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  const keyOf = tileKey;
  for (const entry of rankByBenefit(eligible)) {
    const tile = keyOf(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p5-05.`);
    const tileSelected = selected.filter(row => keyOf(row.tile) === tile).length;
    if (selected.length >= R05_SLOT_COUNT) {
      blocked.set(entry.key, `konec bloku ${R05_FIRST_SLOT}–${R05_FIRST_SLOT + R05_SLOT_COUNT - 1} slotů`);
      continue;
    }
    if (tileSelected >= R05_LIMITS.perTileSlots) {
      blocked.set(entry.key, `limit ${R05_LIMITS.perTileSlots} objektů dlaždice ${tile}`);
      continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > R05_LIMITS.tileTriangles || next.lod1 > R05_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${R05_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(odhad ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${R05_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, row]) => row.fragments > R05_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${R05_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, row]) => row.binGzip > R05_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > R05_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const selectedWithSlots = assignSlots(selected);
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: selectedWithSlots, blocked, triangles, levels };
}

/** Konzervativně ověří, že obálka půdorysu rozšířená o 100 m je pokryta sjednocením listů. */
export function envelopeCoveredBySheets(box, extents) {
  if (!Array.isArray(box) || box.length !== 4 || box.some(v => !Number.isFinite(v)) ||
      !Array.isArray(extents) || extents.length === 0) throw new Error('Neplatná obálka pro kontrolu listů.');
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [e[0], e[2]]).filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...extents.flatMap(e => [e[1], e[3]]).filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  for (let ix = 0; ix < xs.length - 1; ix++) for (let iy = 0; iy < ys.length - 1; iy++) {
    const x = (xs[ix] + xs[ix + 1]) / 2, y = (ys[iy] + ys[iy + 1]) / 2;
    if (!extents.some(e => x >= e[0] && x <= e[2] && y >= e[1] && y <= e[3])) return false;
  }
  return true;
}
