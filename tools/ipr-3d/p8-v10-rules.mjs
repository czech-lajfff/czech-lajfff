// Čistá pravidla společného výběru V10 (dlaždice 7/−6, 7/−3; oddíl p8-10).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V10_TILES = Object.freeze([[7, -6], [7, -3]]);
// Blok oddílu p8-10: alokace Praha 7/8 15 304–15 559 (256 slotů).
export const V10_FIRST_SLOT = 15304;
export const LOD1_MARGIN = 64;
export const V10_LIMITS = Object.freeze({ tileObjects: 128, slots: 256, fragments: 8,
  tileTriangles: 2000, lod1Margin: LOD1_MARGIN, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const key = tile => `${tile[0]}/${tile[1]}`;
const SHEETS = new Map([
  ['7/-6', ['55-0']],
  ['7/-3', ['55-0', '55-1']],
]);

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-10.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V10_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-10.`);
  }
  if (entries.length > V10_LIMITS.slots) throw new Error(`Blok slotů p8-10 má jen ${V10_LIMITS.slots} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V10_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oběma dlaždicemi.
 * +2 000 tris se počítá pro každý LOD zvlášť, s rezervou 64 tris v LOD1.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V10_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-10.`);
    if (selected.length >= V10_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V10_LIMITS.slots} slotů oddílu`); continue;
    }
    const tileCount = counts.get(tile) ?? 0;
    if (tileCount >= V10_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${V10_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V10_LIMITS.tileTriangles ||
        next.lod1 > V10_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V10_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V10_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > V10_LIMITS.tileObjects);
    if (overObjects) { blocked.set(entry.key, `limit ${V10_LIMITS.tileObjects} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V10_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V10_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V10_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V10_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, tileCount + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
