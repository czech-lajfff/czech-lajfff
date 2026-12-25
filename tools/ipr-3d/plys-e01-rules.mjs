// Čistá pravidla společného výběru E01 (Praha-Lysolaje; oddíl plys-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

// Varianta B pro proudy ostatních MČ: rezerva podhodnocení měřeného LOD1.
export const LOD1_MARGIN = 64;

export const E01_TILES = Object.freeze([[-6, -9], [-8, -8], [-7, -9], [-9, -8]]);
export const E01_FIRST_SLOT = 40096;
export const E01_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

// Po prvním převodu a měření celé dlaždice -6/-9 se z jejího konce pořadí odebralo pět střech
// (v původním výběru sloty 40137–40141): LOD0 na hranici dosáhl +2 022 tris. Zůstávají na OSM.
export const E01_MEASUREMENT_REMOVALS = Object.freeze({
  '-6/-9': Object.freeze([203094266, 506708388, 506708551, 506708556, 203092263]),
});

const SHEETS = new Map([
  ['-6/-9', ['27-9', '28-9']],
  ['-8/-8', ['28-9']],
  ['-7/-9', ['28-8', '28-9']],
  ['-9/-8', ['28-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu plys-01.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a střechy uvnitř dlaždice dle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(E01_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu plys-01.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: E01_FIRST_SLOT + i }));
}

/** Výběr hladově řadí přes celý oddíl, ale rozpočty LOD0/LOD1 vede samostatně pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!E01_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu plys-01.`);
    if (selected.length >= E01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${E01_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > E01_LIMITS.tileTriangles || next.lod1 > E01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${E01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${E01_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > E01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${E01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > E01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > E01_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
