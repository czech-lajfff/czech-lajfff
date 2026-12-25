// Čistá pravidla společného výběru O05 (Praha 9, tři dlaždice p9-05).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const O05_TILES = Object.freeze([[10, -9], [11, -8], [11, -9]]);
export const O05_FIRST_SLOT = 45984;
export const O05_BOUNDARY_SHA256 = '3ebbc9e5843ea0d9f15fb00f477ded03e41b8db482407e90321afe8cfc61ee97';
export const LOD1_MARGIN = 64;
export const O05_LIMITS = Object.freeze({ slots: 256, fragments: 8, tileTriangles: 2000,
  binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
export const O05_WALL_REJECTIONS = new Map([
  [8035440, 'tests/unit/ipr-gables.test.ts: t_11_-9.bin, index 762 – normála X nesouhlasí ve Float32; náhradní geometrie.'],
]);

const SHEETS = new Map([
  ['10/-9', ['24-9']],
  ['11/-8', ['24-9', '54-0']],
  ['11/-9', ['24-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

/** Ověří, že celý obdélník půdorysu s lemem leží ve sjednocení obálek listů IPR. */
export function withinSheetUnion(box, extents) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) ||
      box[0] >= box[2] || box[1] >= box[3] || !Array.isArray(extents) || !extents.length) return false;
  const xs = [box[0], box[2]], ys = [box[1], box[3]];
  for (const extent of extents) {
    if (!Array.isArray(extent) || extent.length !== 4 || !extent.every(Number.isFinite) ||
        extent[0] > extent[2] || extent[1] > extent[3]) return false;
    for (const x of [extent[0], extent[2]]) if (x > box[0] && x < box[2]) xs.push(x);
    for (const y of [extent[1], extent[3]]) if (y > box[1] && y < box[3]) ys.push(y);
  }
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2;
    if (!extents.some(e => x >= e[0] && x <= e[2] && y >= e[1] && y <= e[3])) return false;
  }
  return true;
}

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p9-05.`);
  return [...sheets];
}

/** Souvislé sloty v pořadí dlaždic oddílu a uvnitř dlaždice podle výběru. */
export function assignSlots(entries) {
  const order = new Map(O05_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p9-05.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: O05_FIRST_SLOT + i }));
}

/** Odebere z konce výběru určené dlaždice střechy, které neprošly celodlaždicovým měřením. */
export function trimLast(entries, tile, count) {
  const tileKey = key(tile);
  if (!O05_TILES.some(candidate => key(candidate) === tileKey)) {
    throw new Error(`Dlaždice ${tileKey} nepatří oddílu p9-05.`);
  }
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Počet střech k odebrání musí být nezáporné celé číslo.');
  const inTile = entries.filter(entry => key(entry.tile) === tileKey);
  if (count > inTile.length) throw new Error(`Nelze odebrat ${count} střech z ${tileKey}; vybráno je jich ${inTile.length}.`);
  const removed = count ? inTile.slice(-count) : [];
  const removedKeys = new Set(removed.map(entry => entry.key));
  return { selected: assignSlots(entries.filter(entry => !removedKeys.has(entry.key))), removed };
}

/**
 * Hladový výběr podle přínosu/ceny napříč oddílem. Trojúhelníky obou úrovní
 * jsou samostatné rozpočty každé dlaždice; LOD1 drží rezervu 64 trojúhelníků.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map();
  const allowed = new Set(O05_TILES.map(key));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!allowed.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p9-05.`);
    if (selected.length >= O05_LIMITS.slots) {
      blocked.set(entry.key, `limit ${O05_LIMITS.slots} slotů oddílu`);
      continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > O05_LIMITS.tileTriangles || next.lod1 > O05_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${O05_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${O05_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (error) { blocked.set(entry.key, `BIN/oddíl po přidání: ${error.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > O05_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${O05_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > O05_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > O05_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
