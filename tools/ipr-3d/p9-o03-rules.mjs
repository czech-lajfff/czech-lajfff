// Čistá pravidla společného výběru O03 (Praha 9, oddíl p9-03).
import { rankByBenefit } from './p2-n05-rules.mjs';
import { tileWindow } from './p2-n10-rules.mjs';

export { tileWindow };
export const LOD1_MARGIN = 64;

export const O03_TILES = Object.freeze([[11, -4], [9, -8], [10, -7], [11, -5]]);
export const O03_FIRST_SLOT = 43680;
export const O03_LAST_SLOT = 43935;
export const O03_LIMITS = Object.freeze({ slots: 256, tileObjects: 128, fragments: 8,
  tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });

// Celodlaždicové A/B odhalilo +1 volání v denním pohledu 11/−5, když střechy
// změnily frustum culling kvadrantu 0. Tento kvadrant zůstává na OSM; zbytek
// prověřené sady má cap 12, aby nové pořadí po vyřazení skupiny nevložilo jiný kvadrant.
export const O03_DRAW_CALL_POLICIES = Object.freeze([
  Object.freeze({ tile: '11/-5', centerBounds: [5500, -2500, 5750, -2250], maxObjects: 12,
    reason: 'A/B celé dlaždice 11/−5, pohled den: skupina nových střech v kvadrantu 0 zvýšila volání 2→3; ' +
      'kvadrant zůstává na OSM, aby se zachovalo +0 draw callů.' }),
]);

const SHEETS = new Map([
  ['11/-4', ['54-0', '54-1']],
  ['9/-8', ['24-9', '25-9', '54-0', '55-0']],
  ['10/-7', ['54-0', '55-0']],
  ['11/-5', ['54-0']],
]);
const key = tile => `${tile[0]}/${tile[1]}`;

export function sheetsFor(tile) {
  const sheets = SHEETS.get(key(tile));
  if (!sheets) throw new Error(`Dlaždice ${key(tile)} nepatří oddílu p9-03.`);
  return [...sheets];
}

/** Souvislé sloty nejprve podle přiděleného pořadí dlaždic, pak podle pořadí výběru. */
export function assignSlots(entries) {
  const order = new Map(O03_TILES.map((tile, i) => [key(tile), i]));
  for (const entry of entries) if (!order.has(key(entry.tile))) {
    throw new Error(`Dlaždice ${key(entry.tile)} nepatří oddílu p9-03.`);
  }
  if (entries.length > O03_LIMITS.slots) throw new Error(`Oddíl p9-03 přesahuje blok ${O03_FIRST_SLOT}–${O03_LAST_SLOT}.`);
  return entries.map((entry, i) => ({ entry, i }))
    .sort((a, b) => order.get(key(a.entry.tile)) - order.get(key(b.entry.tile)) || a.i - b.i)
    .map(({ entry }, i) => ({ ...entry, slot: O03_FIRST_SLOT + i }));
}

/** Hladový výběr podle přínosu/ceny; trojúhelníky se sčítají zvlášť po LOD a dlaždici. */
export function selectAcrossTiles(eligible, measure) {
  const selected = [], blocked = new Map(), levels = new Map(), objectCounts = new Map();
  const allowed = new Set(O03_TILES.map(key));
  for (const entry of rankByBenefit(eligible)) {
    const tile = key(entry.tile);
    if (!allowed.has(tile)) throw new Error(`Dlaždice ${tile} nepatří oddílu p9-03.`);
    if (selected.length >= O03_LIMITS.slots) {
      blocked.set(entry.key, `limit ${O03_LIMITS.slots} slotů bloku ${O03_FIRST_SLOT}–${O03_LAST_SLOT}`);
      continue;
    }
    const count = objectCounts.get(tile) ?? 0;
    const drawCallPolicy = O03_DRAW_CALL_POLICIES.find(policy => policy.tile === tile);
    const tileObjectLimit = drawCallPolicy?.maxObjects ?? O03_LIMITS.tileObjects;
    if (count >= tileObjectLimit) {
      blocked.set(entry.key, drawCallPolicy
        ? `limit ${tileObjectLimit} střech na dlaždici ${tile} kvůli +0 draw callům`
        : `limit ${O03_LIMITS.tileObjects} objektů na dlaždici ${tile}`);
      continue;
    }
    const current = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    const next = { lod0: current.lod0 + entry.lod0Triangles, lod1: current.lod1 + entry.lod1Triangles };
    if (next.lod0 > O03_LIMITS.tileTriangles || next.lod1 > O03_LIMITS.tileTriangles - LOD1_MARGIN) {
      blocked.set(entry.key, `limit +${O03_LIMITS.tileTriangles} tris dlaždice ${tile} ` +
        `(ΔLOD0 ${next.lod0}, ΔLOD1 ${next.lod1}; rezerva LOD1 ${LOD1_MARGIN}, ` +
        `strop ${O03_LIMITS.tileTriangles - LOD1_MARGIN})`);
      continue;
    }
    const trial = assignSlots([...selected, entry]);
    let size;
    try { size = measure(trial); }
    catch (e) { blocked.set(entry.key, `BIN/oddíl po přidání: ${e.message}`); continue; }
    if (size.reason) { blocked.set(entry.key, size.reason); continue; }
    const overObjects = [...size.tiles].find(([, t]) => (t.objects ?? 0) > O03_LIMITS.tileObjects);
    if (overObjects) {
      blocked.set(entry.key, `limit ${O03_LIMITS.tileObjects} objektů na dlaždici ${overObjects[0]} (${overObjects[1].objects})`);
      continue;
    }
    const overFragments = [...size.tiles].find(([, t]) => (t.fragments ?? 0) > O03_LIMITS.fragments);
    if (overFragments) {
      blocked.set(entry.key, `limit ${O03_LIMITS.fragments} fragmentů dlaždice ${overFragments[0]} (${overFragments[1].fragments})`);
      continue;
    }
    const overBin = [...size.tiles].find(([, t]) => t.binGzip > O03_LIMITS.binGzip);
    if (overBin) {
      blocked.set(entry.key, `limit BIN ${overBin[0]} 16 KiB (${overBin[1].binGzip} B)`);
      continue;
    }
    if (size.partGzip > O03_LIMITS.partGzip) {
      blocked.set(entry.key, `limit oddílu 48 KiB (${size.partGzip} B)`);
      continue;
    }
    selected.push(entry);
    levels.set(tile, next);
    objectCounts.set(tile, count + 1);
  }
  const triangles = new Map([...levels].map(([tile, sums]) => [tile, {
    ...sums, max: Math.max(sums.lod0, sums.lod1),
  }]));
  return { selected: assignSlots(selected), blocked, triangles };
}
