// Doplnění vydaných dávek Prahy 1 o list 57‑0 (rozhodnutí integrátora 17. 12. 2026).
// Rozsah, sloty a mez varianty B bez závislosti na Vite nebo datech světa.
import { LEVEL_LIMIT, LOD1_MARGIN, addLevels, entryLevels } from './p2-variant-b.mjs';

/** Okno dávky = dlaždice s lemem 100 m (stejné jako ve vydané dávce). Sloty 16000–16383 po 128 na dlaždici. */
export const P1_TILES = Object.freeze([
  { tile: [-4, -2], bounds: [-2100, -1100, -1400, -400], slotStart: 16000 },
  { tile: [-3, -2], bounds: [-1600, -1100, -900, -400], slotStart: 16128 },
  { tile: [-2, -2], bounds: [-1100, -1100, -400, -400], slotStart: 16256 },
].map(entry => Object.freeze(entry)));
/** Okno všech tří dlaždic zasahuje do 57‑0 i 57‑1 (buildingSheetSources). */
export const P1_SHEETS = Object.freeze(['57-0', '57-1']);
export const MAX_OBJECTS = 128;
export const MAX_TILE_GZIP = 16 * 1024;
/** Rezerva LOD1 doplnění: odhad po budovách sloučený blok podceňuje až o 56 (T16, sestava 14). */
export const P1_LOD1_MARGIN = 2 * LOD1_MARGIN;

export function p1Tile(tile) {
  const entry = P1_TILES.find(row => row.tile[0] === tile?.[0] && row.tile[1] === tile?.[1]);
  if (!entry) throw new Error(`Dlaždice ${tile} není v doplnění P1 z 57‑0.`);
  return entry;
}

export function p1Slot(tile, index) {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_OBJECTS) throw new Error('Index slotu musí být v rozsahu 0–127.');
  return p1Tile(tile).slotStart + index;
}

/**
 * Vydaná dávka zůstává prefixem: nové sloty až za ní a v bloku dlaždice, nejvýš 128 objektů celkem.
 */
export function appendRows(released, additions, tile) {
  const used = new Set(released.map(row => row.slot));
  const start = p1Tile(tile).slotStart;
  if (released.some(row => row.slot >= start)) throw new Error('Vydaná dávka už zasahuje do bloku doplnění.');
  if (released.length + additions.length > MAX_OBJECTS) throw new Error('Dávka by měla víc než 128 objektů.');
  const rows = additions.map((row, i) => ({ slot: p1Slot(tile, i), id: row.id, iprId: row.iprId }));
  for (const row of rows) if (used.has(row.slot)) throw new Error(`Slot ${row.slot} je obsazený.`);
  return [...released.map(row => ({ ...row })), ...rows];
}

/** Vejde se dlaždice (vydaná část změřená v A/B + doplněk podle odhadu) do meze varianty B? */
export function p1LevelsFit(levels, limit = LEVEL_LIMIT, margin = P1_LOD1_MARGIN) {
  return levels.near <= limit && levels.far <= limit - margin;
}

/** Součty po úrovních: změřený základ vydané dávky plus odhady doplňku. */
export function p1Levels(base, entries) {
  return entries.reduce((sum, entry) => addLevels(sum, entry), { near: base.near, far: base.far });
}

/**
 * Výběr doplňku všech tří dlaždic najednou v pořadí přínosu (`ranked`, položky mají `tileKey`).
 * Každá dlaždice má vlastní mez trojúhelníků (změřený základ vydané dávky + odhad doplňku),
 * objektů a BIN; výchozí oddíl katalogu sdílejí (`partBudget` = volné bajty gzip).
 * `size(tileKey, entries)` vrací { binGzip, rowsGzip } doplňku dlaždice nebo { reason }.
 */
export function selectAdditions({ ranked, tiles, size, partBudget }) {
  const selected = new Map([...tiles.keys()].map(key => [key, []]));
  const used = new Map([...tiles.keys()].map(key => [key, 0]));
  const blocked = new Map();
  let partUsed = 0;
  for (const entry of ranked) {
    const key = entry.tileKey, tile = tiles.get(key), current = selected.get(key);
    if (!tile) throw new Error(`Neznámá dlaždice doplnění ${key}.`);
    if (tile.releasedCount + current.length >= MAX_OBJECTS) { blocked.set(entry, 'limit 128 objektů'); continue; }
    const trial = [...current, entry];
    const levels = p1Levels(tile.base, trial);
    if (!p1LevelsFit(levels)) {
      blocked.set(entry, `limit +${LEVEL_LIMIT} tris dlaždice (ΔLOD0 ${levels.near}, ΔLOD1 ${levels.far}; rezerva LOD1 ${P1_LOD1_MARGIN})`);
      continue;
    }
    const s = size(key, trial);
    if (s.reason) { blocked.set(entry, s.reason); continue; }
    if (s.binGzip > tile.binBudget) { blocked.set(entry, `limit BIN 16 KiB (doplněk ${s.binGzip} B, volno ${tile.binBudget} B)`); continue; }
    const cost = s.binGzip + s.rowsGzip, nextPart = partUsed - used.get(key) + cost;
    if (nextPart > partBudget) { blocked.set(entry, `limit výchozího oddílu 48 KiB (doplněk oddílu ${nextPart} B, volno ${partBudget} B)`); continue; }
    current.push(entry);
    used.set(key, cost);
    partUsed = nextPart;
  }
  return { selected, blocked, partUsed };
}

export { entryLevels };
