// Čistá pravidla společného výběru proudu M06 (Praha 4, oddíl p4-06).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const M06_TILES = Object.freeze([[-1, 9], [0, 9], [1, 9], [4, 8]]);
export const M06_FIRST_SLOT = 38816;
export const LOD1_MARGIN = 64;
export const M06_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-1/9', ['57-3', '57-4']],
  ['0/9', ['57-3', '57-4']],
  ['1/9', ['56-3', '56-4', '57-3', '57-4']],
  ['4/8', ['56-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-06.`);
  return [...sheets];
}

/** Sloty řadí dlaždice dle přidělení a objekty dle pořadí společného výběru. */
export function assignSlots(entries) {
  const order = new Map(M06_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-06.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: M06_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; trojúhelníky LOD0/LOD1 se posuzují odděleně. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-06.`);
    if (selected.length >= M06_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M06_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= M06_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${M06_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > M06_LIMITS.tileTriangles || next.lod1 > M06_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M06_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M06_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > M06_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M06_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > M06_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M06_LIMITS.partGzip) {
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
