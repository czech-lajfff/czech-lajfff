// Čistá pravidla společného výběru V23 (Praha 7 a 8; oddíl p8-23).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';
import { krovakBounds } from './projection.mjs';

export { tileWindow };

export const V23_TILES = Object.freeze([[6, -8], [2, -7], [3, -11], [-4, -11]]);
// Slotový blok p8-23 z p8-streams.json: 20072–20327.
export const V23_FIRST_SLOT = 20072;
export const V23_LOD1_MARGIN = 64;
export const V23_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024 });

const SHEETS = new Map([
  ['6/-8', ['25-9', '55-0']],
  ['2/-7', ['26-9', '56-0']],
  ['3/-11', ['25-8', '25-9', '26-8', '26-9']],
  ['-4/-11', ['27-8']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p8-23.`);
  return [...sheets];
}

/** Sloty řadí dlaždice v přidělení oddílu a uvnitř nich podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(V23_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p8-23.`);
  }
  if (entries.length > V23_LIMITS.slots) throw new Error('Blok slotů p8-23 je plný.');
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: V23_FIRST_SLOT + i }));
}

// Obálky hlaviček SHP EPSG:5514 z definic na origin/main. Ověřujeme sjednocení
// obálek, nikoli pouze shodu jedním listem, protože budova může ležet přes šev.
const SHEET_EXTENTS = Object.freeze({
  '55-0': [-740036, -1042040, -737484, -1039989],
  '56-0': [-742508, -1042035, -739991, -1039998],
  '25-9': [-740012, -1040007, -737490, -1037991],
  '26-9': [-742513, -1040008, -739982, -1037960],
  '25-8': [-740049, -1038012, -737481, -1036036],
  '26-8': [-742509, -1038012, -739989, -1035994],
  '27-8': [-745017, -1038022, -742488, -1036103],
});

function rectangleCovered(box, sheets) {
  const extents = sheets.map(sheet => SHEET_EXTENTS[sheet]);
  if (extents.some(extent => !extent)) throw new Error('Chybí obálka listu IPR V23.');
  const xs = [...new Set([box[0], box[2], ...extents.flatMap(e => [e[0], e[2]])
    .filter(x => x > box[0] && x < box[2])])].sort((a, b) => a - b);
  const ys = [...new Set([box[1], box[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > box[1] && y < box[3])])].sort((a, b) => a - b);
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const cx = (xs[x] + xs[x + 1]) / 2, cy = (ys[y] + ys[y + 1]) / 2;
    if (!extents.some(e => cx >= e[0] && cx <= e[2] && cy >= e[1] && cy <= e[3])) return false;
  }
  return true;
}

/** Celý půdorys i 100m lem musí být uvnitř sjednocení definovaných listů. */
export function footprintInSheets(points, sheets, margin = 100) {
  if (!points || !Number.isInteger(points.length) || points.length < 6 || points.length % 2 ||
      !Number.isFinite(margin) || margin < 0) {
    throw new Error('Neplatný půdorys pro kontrolu listů IPR.');
  }
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  return rectangleCovered(krovakBounds([minX - margin, minZ - margin, maxX + margin, maxZ + margin]), sheets);
}

/** Společný hladový výběr podle přínosu/ceny; LOD0 a LOD1 mají oddělené meze. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!V23_TILES.some(t => key(t) === tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p8-23.`);
    if (selected.length >= V23_LIMITS.slots) {
      blocked.set(entry.key, `limit ${V23_LIMITS.slots} slotů oddílu`); continue;
    }
    const count = counts.get(tile) ?? 0;
    if (count >= V23_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${V23_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > V23_LIMITS.tileTriangles ||
        next.lod1 > V23_LIMITS.tileTriangles - V23_LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${V23_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${V23_LOD1_MARGIN}, strop ${V23_LIMITS.tileTriangles - V23_LOD1_MARGIN})`); continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > V23_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${V23_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > V23_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > V23_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    counts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, { ...sums, max: Math.max(sums.lod0, sums.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
