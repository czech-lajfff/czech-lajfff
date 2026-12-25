// Čistá pravidla společného výběru Q02 (Praha 6, čtyři dlaždice p6-02).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };

export const Q02_TILES = Object.freeze([[-5, -3], [-6, -1], [-6, 0], [-4, -5]]);
export const Q02_FIRST_SLOT = 30256;
export const LOD1_MARGIN = 64;
export const Q02_LIMITS = Object.freeze({ slots: 256, objectsPerTile: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

const tileNames = new Map([
  ['-5/-3', ['57-0', '58-0']],
  ['-6/-1', ['58-0', '58-1']],
  ['-6/0', ['58-1']],
  ['-4/-5', ['57-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = tileNames.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p6-02.`);
  return [...sheets];
}

/** Sloty oddílu p6-02 jsou souvislé od 30256, v globálním pořadí přínos/cena. */
export function assignSlots(entries) {
  for (const entry of entries) if (!tileNames.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p6-02.`);
  }
  if (entries.length > Q02_LIMITS.slots) throw new Error('Blok slotů p6-02 30256–30511 je vyčerpán.');
  return entries.map((entry, i) => ({ ...entry, slot: Q02_FIRST_SLOT + i }));
}

/** Hladový výběr přes všechny dlaždice; rozpočty LOD0/LOD1 platí zvlášť pro každou dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map();
  const totals = new Map();
  const selectedPerTile = new Map();
  const totalFor = tile => totals.get(key(tile)) ?? { lod0: 0, lod1: 0 };
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!tileNames.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p6-02.`);
    if (selected.length >= Q02_LIMITS.slots) {
      blocked.set(entry.key, 'limit 256 slotů oddílu'); continue;
    }
    if ((selectedPerTile.get(tile) ?? 0) >= Q02_LIMITS.objectsPerTile) {
      blocked.set(entry.key, `limit 128 objektů dlaždice ${tile}`); continue;
    }
    const current = totalFor(entry.tile);
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > Q02_LIMITS.tileTriangles || next.lod1 > Q02_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${Q02_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, strop ${Q02_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, value]) => (value.fragments ?? 0) > Q02_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${Q02_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`); continue;
    }
    const overBin = [...size.tiles].find(([, value]) => value.binGzip > Q02_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > Q02_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue;
    }
    selected.push(entry);
    totals.set(tile, next);
    selectedPerTile.set(tile, (selectedPerTile.get(tile) ?? 0) + 1);
  }
  const triangles = new Map([...totals].map(([tile, value]) => [tile,
    { ...value, max: Math.max(value.lod0, value.lod1) }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
