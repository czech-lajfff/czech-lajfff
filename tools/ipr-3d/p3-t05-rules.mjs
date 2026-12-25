// Čistá pravidla výběru T05 (oddíl p3-05, dlaždice 5/1).
// Výběr je společný pro celý oddíl; rozpočet trojúhelníků se počítá samostatně pro LOD0 a LOD1.
import { rankByBenefit } from './p2-n05-rules.mjs';

export const T05_TILES = Object.freeze([[5, 1]]);
export const T05_FIRST_SLOT = 7000 + (5 - 1) * 128;
export const T05_LIMITS = Object.freeze({
  slots: 128, fragments: 8, binGzip: 16 * 1024, tileTriangles: 2000, partGzip: 48 * 1024, drawCalls: 0,
});

/** Okno dávky: dlaždice 500 m se 100m lemem pro soutěž sousedních obrysů. */
export function tileWindow([tx, tz], margin = 100) {
  if (!Number.isInteger(tx) || !Number.isInteger(tz)) throw new Error('Neplatná dlaždice.');
  return [tx * 500 - margin, tz * 500 - margin, tx * 500 + 500 + margin, tz * 500 + 500 + margin];
}

const tileKey = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  if (tileKey(tile) !== '5/1') throw new Error(`Dlaždice ${tileKey(tile)} nepatří oddílu p3-05.`);
  return ['55-1', '55-2', '56-1', '56-2'];
}

/** Sloty v pořadí dlaždic a pořadí kandidátů; dlaždice 5/1 patří oddílu p3-05. */
export function assignSlots(entries) {
  for (const entry of entries) if (tileKey(entry.tile) !== '5/1') {
    throw new Error(`Dlaždice ${tileKey(entry.tile)} nepatří oddílu p3-05.`);
  }
  return entries.map((entry, i) => ({ ...entry, slot: T05_FIRST_SLOT + i }));
}

/**
 * Hladový výběr podle přínosu/ceny. Limit +2 000 se aplikuje na maximum
 * kumulativního přírůstku LOD0 a LOD1, nikoli na jejich součet.
 * `measure` vrací { tiles: Map<soubor,{binGzip,fragments,objects}>, partGzip } nebo { reason }.
 */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), triangles = new Map();
  for (const entry of rankByBenefit(eligible)) {
    if (selected.length >= T05_LIMITS.slots) {
      blocked.set(entry.key, `limit ${T05_LIMITS.slots} slotů oddílu`);
      continue;
    }
    const key = tileKey(entry.tile), previous = triangles.get(key) ?? { lod0: 0, lod1: 0, max: 0 };
    const next = { lod0: previous.lod0 + entry.deltaLod0, lod1: previous.lod1 + entry.deltaLod1 };
    next.max = Math.max(0, next.lod0, next.lod1);
    if (next.max > T05_LIMITS.tileTriangles) {
      blocked.set(entry.key, `limit max(ΔLOD0, ΔLOD1) +${T05_LIMITS.tileTriangles} tris dlaždice ${key} (LOD0 ${next.lod0}, LOD1 ${next.lod1})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); } catch (e) {
      blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`);
      continue;
    }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overBin = [...(size.tiles ?? [])].find(([, tile]) => tile.binGzip > T05_LIMITS.binGzip);
    if (overBin) { blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`); continue; }
    const overFragments = [...(size.tiles ?? [])].find(([, tile]) => (tile.fragments ?? 0) > T05_LIMITS.fragments);
    if (overFragments) { blocked.set(entry.key, `limit ${T05_LIMITS.fragments} úlomků ${overFragments[0]} (${overFragments[1].fragments})`); continue; }
    const overObjects = [...(size.tiles ?? [])].find(([, tile]) => (tile.objects ?? 0) > T05_LIMITS.slots);
    if (overObjects) { blocked.set(entry.key, `limit ${T05_LIMITS.slots} objektů ${overObjects[0]} (${overObjects[1].objects})`); continue; }
    if (size.partGzip > T05_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    triangles.set(key, next);
  }
  return { selected: assignSlots(selected), blocked, triangles };
}
