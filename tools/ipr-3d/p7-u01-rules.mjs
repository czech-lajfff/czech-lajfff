// Čistá pravidla společného výběru U01 (Praha 7/8, oddíl p7-01).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { krovakBounds } from './projection.mjs';

export { tileWindow };

export const U01_TILES = Object.freeze([[1, -3], [-2, -6], [-1, -6]]);
export const U01_FIRST_SLOT = 10_000;
export const LOD1_MARGIN = 64;
export const U01_LIMITS = Object.freeze({ slots: 128, fragments: 8, tileTriangles: 2_000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['1/-3', ['56-0', '56-1']],
  ['-2/-6', ['27-9', '57-0']],
  ['-1/-6', ['26-9', '27-9', '56-0', '57-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p7-01.`);
  return [...sheets];
}

/** Sloty řadí dlaždice dle přidělení a střechy uvnitř dlaždice podle pořadí přínos/cena. */
export function assignSlots(entries) {
  const order = new Map(U01_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p7-01.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: U01_FIRST_SLOT + i }));
}

/** Zda obdélník okna (včetně bezpečnostního lemu) pokrývá sjednocení obálek listů. */
export function coveredBySheetEnvelopes(bounds, sheets) {
  const extents = {
    // Severní řada listů (#900): obálky podle tools/ipr-3d/building-sheets.mjs.
    '26-9': [-742513, -1040008, -739982, -1037960],
    '27-9': [-745014, -1040060, -742490, -1037968],
    '56-0': [-742508, -1042035, -739991, -1039998],
    '56-1': [-742542, -1044023, -739987, -1041975],
    '57-0': [-745032, -1042011, -742473, -1039951],
  };
  const box = krovakBounds(bounds);
  const covers = sheets.map(sheet => extents[sheet]).filter(Boolean);
  if (!covers.length) return false;
  const xs = [...new Set([box[0], box[2], ...covers.flatMap(e => [e[0], e[2]])
    .filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    const left = xs[i], right = xs[i + 1];
    if (right <= left) continue;
    const ranges = covers.filter(e => e[0] <= left + 1e-6 && e[2] >= right - 1e-6)
      .map(e => [e[1], e[3]]).sort((a, b) => a[0] - b[0]);
    let reach = box[1];
    for (const [low, high] of ranges) {
      if (low > reach + 1e-6) break;
      reach = Math.max(reach, high);
      if (reach >= box[3] - 1e-6) break;
    }
    if (reach < box[3] - 1e-6) return false;
  }
  return true;
}

/** Hladový výběr podle přínosu/ceny napříč oddílem; LOD0 a LOD1 se hlídají odděleně. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!U01_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p7-01.`);
    if (selected.length >= U01_LIMITS.slots) {
      blocked.set(entry.key, `limit ${U01_LIMITS.slots} slotů oddílu`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > U01_LIMITS.tileTriangles || next.lod1 > U01_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${U01_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${U01_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > U01_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${U01_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > U01_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > U01_LIMITS.partGzip) {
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
