// Čistá pravidla společného výběru M09 (Praha 4, čtyři přidělené dlaždice).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M09_TILES = Object.freeze([[1, 10], [7, 7], [6, 8], [2, 10]]);
export const M09_FIRST_SLOT = 40608;
export const LOD1_MARGIN = 64;
export const M09_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['1/10', ['56-3', '56-4', '57-3', '57-4']],
  ['7/7', ['55-3', '56-3']],
  ['6/8', ['55-3', '55-4', '56-3', '56-4']],
  ['2/10', ['56-3', '56-4', '57-3', '57-4']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-09.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu, uvnitř podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(M09_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-09.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: M09_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají nezávislé meze. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!M09_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-09.`);
    if (selected.length >= M09_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M09_LIMITS.slots} slotů oddílu`); continue;
    }
    const tileObjects = selected.reduce((count, row) => count + (key(row.tile) === tile ? 1 : 0), 0);
    if (tileObjects >= M09_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${M09_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > M09_LIMITS.tileTriangles ||
        next.lod1 > M09_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M09_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M09_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > M09_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M09_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > M09_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M09_LIMITS.partGzip) {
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
