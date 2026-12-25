// Čistá pravidla společného výběru M15 (Praha 4, dlaždice 9/8, 7/10, 9/9; oddíl p4-15).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };
export const LOD1_MARGIN = 64;

export const M15_TILES = Object.freeze([[9, 8], [7, 10], [9, 9]]);
export const M15_FIRST_SLOT = 44704;
export const M15_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

// Výsledné měření celé dlaždice 7/10 po převodu dalo ΔLOD1 +2 052.
// Odebereme šest střech z konce pořadí, bez doplnění novými kandidáty; sloty se znovu seřadí souvisle.
export const M15_MEASURE_REJECTIONS = new Map([
  [61603610, 'Odebráno z konce pořadí po měření celé dlaždice 7/10: ΔLOD1 +2 052 > 2 000.'],
  [363619011, 'Odebráno z konce pořadí po měření celé dlaždice 7/10: ΔLOD1 +2 052 > 2 000.'],
  [61603548, 'Odebráno z konce pořadí po měření celé dlaždice 7/10: ΔLOD1 +2 052 > 2 000.'],
  [61603529, 'Odebráno z konce pořadí po měření celé dlaždice 7/10: ΔLOD1 +2 052 > 2 000.'],
  [61603595, 'Odebráno z konce pořadí po měření celé dlaždice 7/10: ΔLOD1 +2 052 > 2 000.'],
  [61603641, 'Odebráno z konce pořadí po měření celé dlaždice 7/10: ΔLOD1 +2 052 > 2 000.'],
]);

const SHEETS = new Map([
  ['9/8', ['55-3', '55-4']],
  ['7/10', ['55-4', '56-4']],
  ['9/9', ['55-3', '55-4']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p4-15.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle pořadí přidělení; uvnitř dlaždice podle přínosu/ceny. */
export function assignSlots(entries) {
  const order = new Map(M15_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p4-15.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: M15_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny napříč oddílem; LOD0 a LOD1 mají vlastní limit. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!M15_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p4-15.`);
    if (selected.filter(row => key(row.tile) === tile).length >= M15_LIMITS.tileObjects) {
      blocked.set(entry.key, `limit ${M15_LIMITS.tileObjects} objektů dlaždice ${tile}`); continue;
    }
    if (selected.length >= M15_LIMITS.slots) {
      blocked.set(entry.key, `limit ${M15_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > M15_LIMITS.tileTriangles ||
        next.lod1 > M15_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${M15_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${M15_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > M15_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${M15_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > M15_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > M15_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  // Měření po převodu má přednost před odhadem: výslovně odeber střechy z konce pořadí.
  const kept = selected.filter(entry => {
    const reason = M15_MEASURE_REJECTIONS.get(entry.osmId);
    if (reason) blocked.set(entry.key, reason);
    return !reason;
  });
  const finalLevels = new Map();
  for (const entry of kept) {
    const tile = key(entry.tile), current = finalLevels.get(tile) ?? { lod0: 0, lod1: 0 };
    finalLevels.set(tile, { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles });
  }
  const triangles = new Map([...finalLevels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(kept), blocked, triangles };
}
