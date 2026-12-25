// Jediný plán výřezů pro převodník i registr. Vstupem jsou celé dávky po parseBatch.
import { readFileSync } from 'node:fs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { BRIDGES, BUILDING_BOUNDS, BUILDING_TILE, BUILDINGS, PRAHA1_BUILDING_BATCHES } from './pilot.mjs';
import { objectParts } from './object-parts.mjs';

const pilotFile = tileFile(...BUILDING_TILE);
const neighbour = BUILDINGS.find(b => b.slot === 7);
// V pilot-buildings.json ještě chybí ID IPR pilotu. Připnuto podle vydaných
// slotů 1–6 (datový podklad © IPR Praha, CC BY 4.0), nikoli z výstupu převodu.
const pilotIpr = { 1: 74279, 2: 74632, 3: 74424, 4: 74483, 5: 74379, 6: 74562 };

function pilotSelection(rows) {
  const approved = BUILDINGS.filter(b => !b.exclude);
  if (!neighbour?.exclude || rows.length !== approved.length || approved.some(({ slot, id }, i) =>
    rows[i].slot !== slot || rows[i].id !== id || !pilotIpr[slot] ||
    (rows[i].iprId !== undefined && rows[i].iprId !== pilotIpr[slot]))) {
    throw new Error('Změněná vazba pilotu nebo chybějící kontrolní soused.');
  }
  return rows.map(row => ({ ...row, iprId: pilotIpr[row.slot] }));
}

function checkReplacement(file, previous, buildings) {
  const bySlot = new Map(buildings.map(row => [row.slot, row]));
  for (const { slot, id, iprId } of previous) {
    const row = bySlot.get(slot);
    if (!row || row.id !== id || row.iprId !== iprId) {
      throw new Error(`Dávka ${file} nezachovala slot ${slot} (OSM ${id}, IPR ${iprId}).`);
    }
  }
}

function register(seen, id, type) {
  if (seen.has(id)) throw new Error(`Duplicita ${type}: ${id}.`);
  seen.add(id);
}

export function resolveBuildingBatches(batches) {
  const registry = JSON.parse(readFileSync(new URL('./pilot-buildings.json', import.meta.url)));
  const originals = [{ tile: BUILDING_TILE, bounds: BUILDING_BOUNDS }, ...PRAHA1_BUILDING_BATCHES];
  const windows = new Map(originals.map(batch => [tileFile(...batch.tile), batch]));
  if (windows.size !== originals.length || Object.keys(registry).length !== windows.size ||
      [...windows.keys()].some(file => !registry[file]?.length)) {
    throw new Error('Výřezy pilotu a D1–D6 neodpovídají registru.');
  }
  const pilot = pilotSelection(registry[pilotFile]);
  const claimed = new Set();
  for (const batch of batches) {
    const file = tileFile(...batch.tile);
    register(claimed, file, 'dlaždice');
    if (windows.has(file)) {
      checkReplacement(file, file === pilotFile ? pilot : registry[file], batch.buildings);
    }
    // Map.set ponechá pořadí původních výřezů a nikdy nezpracuje tutéž dlaždici dvakrát.
    windows.set(file, batch);
    registry[file] = batch.buildings;
  }

  const slots = new Set([neighbour.slot, ...BRIDGES.map(b => b.slot)]);
  const ids = new Set([neighbour.id, ...BRIDGES.flatMap(b => b.ids)]);
  const ipr = new Set(BRIDGES.map(b => b.iprId)), parts = objectParts(), partIds = new Set();
  const buildingBatches = [];
  for (const [file, batch] of windows) {
    const rows = file === pilotFile && !claimed.has(file) ? pilot : registry[file];
    for (const { slot, id, iprId, secondIprId, secondOsmId } of rows) {
      if (!Number.isSafeInteger(iprId) || iprId < 1) throw new Error(`Chybí ID IPR pro slot ${slot} v ${file}.`);
      register(slots, slot, 'slotu');
      register(ids, id, 'OSM');
      if (secondOsmId !== undefined) register(ids, secondOsmId, 'OSM');
      // Díly jednoho objektu (D183) sdílejí ID_BUD, úplnost skupiny ověří převodník i validace.
      if (!parts.get(iprId)?.includes(slot)) register(ipr, iprId, 'IPR');
      else if (!partIds.has(iprId)) { register(ipr, iprId, 'IPR'); partIds.add(iprId); }
      if (secondIprId !== undefined) register(ipr, secondIprId, 'IPR');
    }
    // Soused soutěží a je výslovně zamítnut i v rozšířeném okně. Nikdy nejde do registru.
    const selection = file === pilotFile ? [...rows, neighbour].sort((a, b) => a.slot - b.slot) : rows;
    buildingBatches.push({ ...batch, file, selection });
  }
  return { registry, buildingBatches };
}
