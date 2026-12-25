// Čistá pravidla společného výběru V03 (dlaždice 8/−6, 6/−7, 6/−4; oddíl p8-03).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const V03_TILES = Object.freeze([[8, -6], [6, -7], [6, -4]]);
export const V03_FIRST_SLOT = 13_512;
export const V03_SLOT_COUNT = 256;
export const LOD1_MARGIN = 64;
export const V03_LIMITS = Object.freeze({ objectsPerTile: 128, slots: V03_SLOT_COUNT,
  fragments: 8, tileTriangles: 2_000, binGzip: 16 * 1024, partGzip: 48 * 1024 });

// Hlavičky SHP v EPSG:5514, zaokrouhlené ven na celé metry (building-sheets.mjs).
export const SHEET_ENVELOPES = Object.freeze({
  '55-0': Object.freeze([-740036, -1042040, -737484, -1039989]),
  '55-1': Object.freeze([-740011, -1044096, -737483, -1041996]),
  '25-9': Object.freeze([-740012, -1040007, -737490, -1037991]),
});

const SHEETS = new Map([
  ['8/-6', ['55-0']],
  ['6/-7', ['25-9', '55-0']],
  ['6/-4', ['55-0', '55-1']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-03.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V03_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-03.`);
  }
  if (entries.length > V03_SLOT_COUNT) throw new Error(`Blok slotů p8-03 má jen ${V03_SLOT_COUNT} slotů.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V03_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem.
 * Limit 128 objektů a +2 000 trojúhelníků platí pro každou dlaždici zvlášť;
 * odhad LOD1 má rezervu 64, proto nejvýše 1 936. Pás prolnutí se do limitu
 * nesčítá. Velikost oddílu a 256 slotů se kontrolují přes celý výběr.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V03_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-03.`);
    if (selected.length >= V03_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V03_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= V03_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${V03_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V03_LIMITS.tileTriangles ||
        next.lod1 > V03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V03_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${V03_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([file, t]) => {
      const tileKey = file.replace(/^t_/, '').replace(/\.bin$/, '').replace('_', '/');
      return (t.objects ?? 0) > V03_LIMITS.objectsPerTile ||
        (counts.get(tileKey) ?? 0) + (tileKey === tile ? 1 : 0) > V03_LIMITS.objectsPerTile;
    });
    if (overObjects) {
      blocked.set(entry.key, `limit ${V03_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]}`); continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V03_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V03_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V03_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
