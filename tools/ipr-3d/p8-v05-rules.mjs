// Čistá pravidla společného výběru V05 (dlaždice 3/−2, 8/−4, 9/−7; oddíl p8-05).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const P8_V05_TILES = Object.freeze([[3, -2], [8, -4], [9, -7]]);
// Slotový blok oddílu p8-05 přidělený v p78-streams.json.
export const P8_V05_FIRST_SLOT = 14024;
export const LOD1_MARGIN = 64;
export const P8_V05_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['3/-2', ['56-1']],
  ['8/-4', ['55-0', '55-1']],
  ['9/-7', ['54-0', '55-0']],
]);
// Kladové obálky EPSG:5514 z SHP hlaviček, shodné s building-sheets.mjs.
// Zachováno lokálně, protože sdílený modul záměrně neexportuje interní definice.
export const SHEET_EXTENTS = new Map([
  ['54-0', [-737759, -1042020, -734980, -1039991]],
  ['55-0', [-740036, -1042040, -737484, -1039989]],
  ['55-1', [-740011, -1044096, -737483, -1041996]],
  ['56-1', [-742542, -1044023, -739987, -1041975]],
]);
// V A/B se ve fixed view „střechy“ měnil frustum culling kvadrantu 2 na 8/−4
// (+1 draw call). Tento kvadrant proto zůstává na náhradní geometrii OSM.
export const DRAW_CALL_BLOCKED_QUADRANTS = new Map([['8/-4', [2]]]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-05.`);
  return [...sheets];
}

/** Sloty řadí dlaždice podle přidělení oddílu a objekty podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(P8_V05_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-05.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: P8_V05_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; LOD0/LOD1 se počítají odděleně po dlaždicích. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!P8_V05_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-05.`);
    if (selected.length >= P8_V05_LIMITS.slots) {
      blocked.set(entry.key, `limit ${P8_V05_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= P8_V05_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${P8_V05_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > P8_V05_LIMITS.tileTriangles ||
        next.lod1 > P8_V05_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${P8_V05_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${P8_V05_LIMITS.tileTriangles - LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > P8_V05_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${P8_V05_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > P8_V05_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > P8_V05_LIMITS.partGzip) {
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
