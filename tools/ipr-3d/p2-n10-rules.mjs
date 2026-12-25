// Čistá pravidla výběru N10 (oddíl p2-10 přes tři dlaždice). Bez závislosti na Vite nebo datech světa.
import { rankByBenefit } from './p2-n05-rules.mjs';
import { addLevels, levelEstimate, levelsFit, nextSlots } from './p2-variant-b.mjs';

export const N10_TILES = Object.freeze([[3, 3], [3, 4], [2, 4]]);
// 128slotový blok oddílu p2-10: 5000 + (10 − 1) · 128.
export const N10_FIRST_SLOT = 5000 + 9 * 128;
export const N10_LIMITS = Object.freeze({
  slots: 128, fragments: 8, tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024,
});

// Střechy, které po zápisu neprojdou kontrolou stěn tests/unit/ipr-gables.test.ts; zůstávají na náhradní geometrii OSM.
export const N10_WALL_REJECTIONS = new Map([
  [28253393, 'tests/unit/ipr-gables.test.ts: stěna IPR leží vně fasády (index 48); náhradní geometrie.'],
]);

/** Okno dávky: dlaždice 500 m se 100m lemem pro soutěž sousedních obrysů. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

const tileKey = tile => `${tile[0]}/${tile[1]}`;

/**
 * Souvislé sloty v pořadí dlaždic oddílu; uvnitř dlaždice v pořadí výběru.
 * Vrací nové pole záznamů s `slot`.
 */
export function assignSlots(entries, tiles = N10_TILES, firstSlot = N10_FIRST_SLOT) {
  const order = new Map(tiles.map((tile, i) => [tileKey(tile), i]));
  for (const entry of entries) {
    if (!order.has(tileKey(entry.tile))) throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu.`);
  }
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(tileKey(a.entry.tile)) - order.get(tileKey(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: firstSlot + i }));
}

/**
 * Hladový výběr podle přínosu/ceny přes všechny dlaždice oddílu.
 * `measure(trial)` vrací { tiles: Map<klíč dlaždice, { binGzip }>, partGzip } nebo { reason }.
 * Mez trojúhelníků platí po dlaždicích a podle varianty B pro LOD0 a LOD1 zvlášť
 * (`nearTriangles`, `farTriangles`); záznam bez rozdělení se počítá celým `cameraTriangles`.
 * `kept` = vydané záznamy oddílu se sloty (doplnění dávky): zůstávají vybrané se svými sloty
 * a nové záznamy dostanou další sloty bloku za nejvyšším vydaným.
 * Vrací vybrané záznamy (se sloty), důvody odmítnutí podle `key`, odhad po dlaždicích
 * (`triangles`, max obou úrovní) a součty po úrovních (`levels`).
 */
export function selectAcrossTiles(eligible, measure, limits = N10_LIMITS, tiles = N10_TILES, firstSlot = N10_FIRST_SLOT, kept = []) {
  const selected = [...kept], blocked = new Map(), levels = new Map();
  const fragments = new Map();
  const zero = { near: 0, far: 0 }, keptKeys = new Set(kept.map(entry => entry.key));
  for (const entry of kept) {
    const key = tileKey(entry.tile);
    levels.set(key, addLevels(levels.get(key) ?? zero, entry));
    fragments.set(key, (fragments.get(key) ?? 0) + (entry.fragments ?? 0));
  }
  const keptSlots = kept.map(entry => entry.slot);
  const withSlots = list => {
    if (!kept.length) return assignSlots(list, tiles, firstSlot);
    const fresh = nextSlots(firstSlot, keptSlots, list.length - kept.length, limits.slots);
    return list.map((entry, i) => i < kept.length ? entry : { ...entry, slot: fresh[i - kept.length] });
  };
  for (const entry of rankByBenefit(eligible)) {
    if (keptKeys.has(entry.key)) continue;
    const key = tileKey(entry.tile);
    if (selected.length >= limits.slots) { blocked.set(entry.key, `limit ${limits.slots} slotů oddílu`); continue; }
    const next = addLevels(levels.get(key) ?? zero, entry), tris = levelEstimate(next);
    if (!levelsFit(next, limits.tileTriangles)) {
      blocked.set(entry.key, `limit +${limits.tileTriangles} tris dlaždice ${key} (odhad ${tris}: LOD0 ${next.near}, LOD1 ${next.far})`); continue;
    }
    const nextFragments = (fragments.get(key) ?? 0) + (entry.fragments ?? 0);
    if (nextFragments > limits.fragments) {
      blocked.set(entry.key, `limit ${limits.fragments} fragmentů dlaždice ${key}`); continue;
    }
    const trial = withSlots([...selected, entry]);
    let size;
    try { size = measure(trial); } catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overFragments = [...size.tiles].find(([, tile]) => (tile.fragments ?? 0) > limits.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${limits.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > limits.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    if (size.partGzip > limits.partGzip) { blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`); continue; }
    selected.push(entry);
    levels.set(key, next);
    fragments.set(key, nextFragments);
  }
  const triangles = new Map([...levels].map(([key, sum]) => [key, levelEstimate(sum)]));
  return { selected: withSlots(selected), blocked, triangles, levels };
}
