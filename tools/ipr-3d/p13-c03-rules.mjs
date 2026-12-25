// Čistá pravidla společného výběru C03 (dlaždice −12/10, −11/11, −12/11; oddíl p13-03).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const C03_TILES = Object.freeze([[-12, 10], [-11, 11], [-12, 11]]);
export const C03_FIRST_SLOT = 47264;
export const LOD1_MARGIN = 64;
export const C03_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

// Ruční náhrada po kontrole hotových stěn testem ipr-gables: vnitřní strana stěny vychází mimo půdorys.
export const C03_WALL_REJECTIONS = new Map([
  [89980405, 'Stěna IPR leží vně fasády (tests/unit/ipr-gables.test.ts, LOD0 index 84 / LOD1 index 81).'],
  [89980539, 'Stěna IPR leží vně fasády (tests/unit/ipr-gables.test.ts, LOD0 index 198 / LOD1 index 141).'],
]);

const SHEETS = new Map([
  ['-12/10', ['59-3']],
  ['-11/11', ['59-3', '59-4']],
  ['-12/11', ['59-3', '59-4']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p13-03.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(C03_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p13-03.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: C03_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0 a LOD1 se omezují zvlášť na každé dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!C03_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p13-03.`);
    if (selected.length >= C03_LIMITS.slots) {
      blocked.set(entry.key, `limit ${C03_LIMITS.slots} slotů bloku oddílu`); continue;
    }
    if (selected.filter(row => key(row.tile) === tile).length >= C03_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${C03_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > C03_LIMITS.tileTriangles ||
        next.lod1 > C03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${C03_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${C03_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > C03_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${C03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > C03_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > C03_LIMITS.partGzip) {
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
