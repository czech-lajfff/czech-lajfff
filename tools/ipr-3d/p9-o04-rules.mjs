// Čistá pravidla společného výběru O04 (Praha 9; oddíl p9-04).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const O04_TILES = Object.freeze([[9, -9], [11, -6], [10, -8], [11, -7]]);
export const O04_FIRST_SLOT = 44960;
export const O04_LAST_SLOT = 45215;
export const LOD1_MARGIN = 64;
export const O04_LIMITS = Object.freeze({ slots: 128, slotBlock: 256, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['9/-9', ['24-9', '25-9']],
  ['11/-6', ['54-0']],
  ['10/-8', ['24-9', '25-9', '54-0', '55-0']],
  ['11/-7', ['54-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p9-04.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení O04 a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(O04_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p9-04.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: O04_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; rozpočty LOD0 a LOD1 platí pro každou dlaždici zvlášť. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p9-04.`);
    if (selected.length >= O04_LIMITS.slots) {
      blocked.set(entry.key, `limit ${O04_LIMITS.slots} objektů oddílu`); continue;
    }
    if (selected.length >= O04_LIMITS.slotBlock) {
      blocked.set(entry.key, `blok slotů O04 končí ${O04_LAST_SLOT}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > O04_LIMITS.tileTriangles || next.lod1 > O04_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${O04_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${O04_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > O04_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${O04_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > O04_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > O04_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
