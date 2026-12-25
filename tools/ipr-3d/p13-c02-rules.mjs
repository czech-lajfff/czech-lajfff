// Čistá pravidla společného výběru C02 (Praha 13, oddíl p13-02).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const P13C02_TILES = Object.freeze([[-12, 8], [-11, 10], [-12, 9]]);
export const P13C02_FIRST_SLOT = 46496;
export const LOD1_MARGIN = 64;
export const P13C02_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
// Kvalitativní výjimka potvrzená kontrolou stěn v ipr-gables.test.ts.
export const P13C02_REJECTIONS = new Map([
  [53379374, 'tests/unit/ipr-gables.test.ts: stěna IPR leží vně fasády (indexy 219/237); náhradní geometrie.'],
]);

const SHEETS = new Map([
  ['-12/8', ['59-3']],
  ['-11/10', ['59-3']],
  ['-12/9', ['59-3']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p13-02.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení C02 a uvnitř podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(P13C02_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p13-02.`);
  }
  if (entries.length > P13C02_LIMITS.slots) throw new Error('Výběr překročil blok 256 slotů oddílu p13-02.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: P13C02_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limity a odhad LOD platí zvlášť pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!P13C02_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p13-02.`);
    if (selected.length >= P13C02_LIMITS.slots) {
      blocked.set(entry.key, `limit ${P13C02_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= P13C02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${P13C02_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P13C02_LIMITS.tileTriangles ||
        next.lod1 > P13C02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${P13C02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${P13C02_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    let size;
    try { size = measure(assignSlots([...selected, entry])); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > P13C02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${P13C02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > P13C02_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > P13C02_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1), objects: counts.get(tile) ?? 0,
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
