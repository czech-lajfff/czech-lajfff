// Čistá pravidla společného výběru Q12 (Praha 6, čtyři dlaždice; oddíl p6-12).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q12_TILES = Object.freeze([[-4, -9], [-7, -7], [-9, -4], [-6, -8]]);
export const Q12_FIRST_SLOT = 32816;
export const LOD1_MARGIN = 64;
export const Q12_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const SHEETS = new Map([
  ['-4/-9', ['27-9']],
  ['-7/-7', ['28-9']],
  ['-9/-4', ['58-0']],
  ['-6/-8', ['27-9', '28-9']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-12.`);
  return [...sheets];
}

/** Přesné pokrytí obdélníku půdorysu s lemem sjednocením obálek z použitých SHP. */
export function envelopeCoveredBySheets(envelope, sheetEnvelopes) {
  const valid = box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) &&
    box[0] < box[2] && box[1] < box[3];
  if (!valid(envelope) || !Array.isArray(sheetEnvelopes) || !sheetEnvelopes.length ||
      !sheetEnvelopes.every(valid)) return false;
  const x = new Set([envelope[0], envelope[2]]), y = new Set([envelope[1], envelope[3]]);
  for (const sheet of sheetEnvelopes) {
    if (sheet[0] > envelope[0] && sheet[0] < envelope[2]) x.add(sheet[0]);
    if (sheet[2] > envelope[0] && sheet[2] < envelope[2]) x.add(sheet[2]);
    if (sheet[1] > envelope[1] && sheet[1] < envelope[3]) y.add(sheet[1]);
    if (sheet[3] > envelope[1] && sheet[3] < envelope[3]) y.add(sheet[3]);
  }
  const xs = [...x].sort((a, b) => a - b), ys = [...y].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
    if (!sheetEnvelopes.some(sheet => sheet[0] <= x0 && sheet[2] >= x1 && sheet[1] <= y0 && sheet[3] >= y1)) return false;
  }
  return true;
}

/** Sloty od 32816 souvisle podle pořadí společného výběru oddílu. */
export function assignSlots(entries) {
  if (entries.length > Q12_LIMITS.slots) throw new Error(`Oddíl p6-12 překračuje blok ${Q12_LIMITS.slots} slotů.`);
  for (const entry of entries) if (!SHEETS.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-12.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: Q12_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; limity LOD0 a LOD1 platí zvlášť pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), counts = new Map();
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!SHEETS.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-12.`);
    if (selected.length >= Q12_LIMITS.slots) {
      blocked.set(entry.key, `limit ${Q12_LIMITS.slots} slotů oddílu`); continue;
    }
    if ((counts.get(tile) ?? 0) >= Q12_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit ${Q12_LIMITS.objectsPerTile} objektů dlaždice ${tile}`); continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q12_LIMITS.tileTriangles ||
        next.lod1 > Q12_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q12_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q12_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...(size.tiles ?? [])].find(([, t]) => (t.objects ?? 0) > Q12_LIMITS.objectsPerTile);
    if (overObjects) {
      blocked.set(entry.key, `limit ${Q12_LIMITS.objectsPerTile} objektů dlaždice ${overObjects[0]} (${overObjects[1].objects})`);
      continue;
    }
    const overFragments = [...(size.tiles ?? [])].find(([, t]) => (t.fragments ?? 0) > Q12_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q12_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...(size.tiles ?? [])].find(([, t]) => t.binGzip > Q12_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q12_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    counts.set(tile, (counts.get(tile) ?? 0) + 1);
    levels.set(tile, next);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
