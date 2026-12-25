// Čistá pravidla společného výběru M02 (Praha 4, čtyři dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const P4_M02_TILES = Object.freeze([[1, 6], [2, 6], [3, 6], [-1, 7]]);
export const P4_M02_FIRST_SLOT = 36768;
export const LOD1_MARGIN = 64;
export const P4_M02_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['1/6', ['56-2', '56-3', '57-2', '57-3']],
  ['2/6', ['56-2', '56-3']],
  ['3/6', ['56-3']],
  ['-1/7', ['57-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-02.`);
  return [...sheets];
}

/** Ověřuje, že celý EPSG:5514 obdélník pokrývá sjednocení obálek zdrojových listů. */
export function boxCoveredByExtents(box, extents) {
  const validBox = Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) &&
    box[0] < box[2] && box[1] < box[3];
  if (!validBox || !Array.isArray(extents) || extents.some(e => !Array.isArray(e) || e.length !== 4 ||
      !e.every(Number.isFinite) || e[0] > e[2] || e[1] > e[3])) throw new Error('Neplatná obálka listu IPR.');
  if (!extents.length) return false;
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  const covered = (x, y) => extents.some(e => e[0] <= x && x <= e[2] && e[1] <= y && y <= e[3]);
  for (const x of xs) for (const y of ys) if (!covered(x, y)) return false;
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (!covered((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) return false;
  }
  return true;
}

/** Sloty řadí dlaždice podle přidělení oddílu a uvnitř dlaždice podle výběru. */
export function assignSlots(entries) {
  const order = new Map(P4_M02_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-02.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: P4_M02_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny přes celý oddíl; limity geometrie platí po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!P4_M02_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-02.`);
    if (selected.length >= P4_M02_LIMITS.slots) {
      blocked.set(entry.key, `limit ${P4_M02_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= P4_M02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${P4_M02_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P4_M02_LIMITS.tileTriangles ||
        next.lod1 > P4_M02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${P4_M02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, ` +
        `strop ${P4_M02_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > P4_M02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${P4_M02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} ` +
        `(${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > P4_M02_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue;
    }
    if (size.partGzip > P4_M02_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
