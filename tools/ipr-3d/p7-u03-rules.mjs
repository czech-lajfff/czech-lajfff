// Čistá pravidla společného výběru U03 (Praha 7 a 8, oddíl p7-03).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { wgsToKrovak } from '../fetch-dem.mjs';
import { toLatLon } from '../lib/proj.mjs';

export { tileWindow };

export const U03_TILES = Object.freeze([[4, -6], [2, -5], [2, -6], [1, -6]]);
export const U03_FIRST_SLOT = 10512;
export const LOD1_MARGIN = 64;
export const U03_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024 });

// Obálky listů definovaných na main, v EPSG:5514. Používají se pouze
// k vyřazení půdorysů (včetně stometrového výběrového lemu) mimo kompletní zdroj.
export const U03_SHEET_ENVELOPES = Object.freeze({
  // Severní řada listů (#900): obálka podle tools/ipr-3d/building-sheets.mjs.
  '26-9': Object.freeze([-742513, -1040008, -739982, -1037960]),
  '55-0': Object.freeze([-740036, -1042040, -737484, -1039989]),
  '56-0': Object.freeze([-742508, -1042035, -739991, -1039998]),
});

const SHEETS = new Map([
  ['4/-6', ['55-0', '56-0']],
  ['2/-5', ['56-0']],
  ['2/-6', ['56-0']],
  ['1/-6', ['26-9', '56-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p7-03.`);
  return [...sheets];
}

/** Půdorys OSM a jeho 100m soutěžní lem leží celý v obálce povolených listů? */
export function footprintInsideSheets(points, sheets, margin = 100) {
  if (!points || points.length < 6 || points.length % 2 || !Number.isFinite(margin) || margin < 0) return false;
  const envelopes = sheets.map(sheet => U03_SHEET_ENVELOPES[sheet]).filter(Boolean);
  if (envelopes.length !== sheets.length || !envelopes.length) return false;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    if (!Number.isFinite(points[i]) || !Number.isFinite(points[i + 1])) return false;
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  const corners = [[minX - margin, minZ - margin], [minX - margin, maxZ + margin],
    [maxX + margin, minZ - margin], [maxX + margin, maxZ + margin]];
  const localToKrovak = ([x, z]) => wgsToKrovak(...toLatLon(x, z));
  return corners.map(localToKrovak).every(([x, y]) =>
    envelopes.some(([left, bottom, right, top]) => x >= left && x <= right && y >= bottom && y <= top));
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(U03_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p7-03.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: U03_FIRST_SLOT + i }));
}

/**
 * Výběr podle přínosu/ceny napříč oddílem; rozpočet trojúhelníků se hlídá po
 * dlaždicích a zvlášť pro LOD0/LOD1. LOD1 zůstává pod 1 936 jako rezerva měření.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!U03_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p7-03.`);
    if (selected.length >= U03_LIMITS.slots) {
      blocked.set(entry.key, `limit ${U03_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= U03_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${U03_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > U03_LIMITS.tileTriangles || next.lod1 > U03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${U03_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${U03_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > U03_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${U03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > U03_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > U03_LIMITS.partGzip) {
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
