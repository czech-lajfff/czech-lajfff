// Čistá pravidla společného výběru Q15 (čtyři dlaždice Prahy 6, oddíl p6-15).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q15_TILES = Object.freeze([[-7, -8], [-8, -7], [-9, -6], [-10, -4]]);
export const Q15_FIRST_SLOT = 33584;
export const LOD1_MARGIN = 64;
export const Q15_LIMITS = Object.freeze({ slotBlock: 256, tileObjects: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const sheetMap = new Map([
  ['-7/-8', ['28-9']],
  ['-8/-7', ['28-9']],
  ['-9/-6', ['28-9', '58-0']],
  ['-10/-4', ['58-0', '59-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = sheetMap.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-15.`);
  return [...sheets];
}

/** Sloty oddílu p6-15 jsou souvislé od 33584; pořadí dlaždic určuje jejich blok. */
export function assignSlots(entries) {
  if (entries.length > Q15_LIMITS.slotBlock) throw new Error('Blok 33584–33839 nestačí; výběr se musí zastavit.');
  const order = new Map(Q15_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-15.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: Q15_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; počty a oba LOD limity platí samostatně pro dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), objects = new Map();
  const withSlots = entries => assignSlots(entries);
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!sheetMap.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-15.`);
    if (selected.length >= Q15_LIMITS.slotBlock) {
      blocked.set(entry.key, 'blok 33584–33839 (256 slotů)'); continue;
    }
    const count = (objects.get(tile) ?? 0) + 1;
    if (count > Q15_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${Q15_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q15_LIMITS.tileTriangles || next.lod1 > Q15_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q15_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q15_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = withSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > Q15_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q15_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > Q15_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q15_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objects.set(tile, count);
  }
  const triangles = new Map([...levels].map(([tile, sums]) =>
    [tile, { lod0: sums.lod0, lod1: sums.lod1, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: withSlots(selected), blocked, triangles, levels, objects };
}
