// Sestaví výběr N06 pro dlaždici −1/3 z inventury (sestupně podle přínosu)
// a odvodí důkazy přesahů IPRB do sousední dlaždice −1/4.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeTerrain, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { resolveRawDir } from './p2-n06-inventory.mjs';
import { acceptedObjects } from './pilot.mjs';
import { matchBuildingWindow, readBuildingSheets } from './building-sheets.mjs';
import { encodeTiles } from './tiles.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const TILE = [-1, 3];
export const OWNER = 't_-1_3.bin';
export const BOUNDS = [-650, 1350, 150, 2150];
export const SHEETS = ['57-2'];
export const MAX_OBJECTS = 128;
export const FIRST_SLOT = 5000 + (6 - 1) * MAX_OBJECTS;
export const LAST_SLOT = FIRST_SLOT + MAX_OBJECTS - 1;

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Jednoznačné shody s doloženým přínosem; řazené sestupně podle přínosu.
// Vstupem jsou výsledky inventury (runAudit), nezávisle na tom, co už je vydané.
export function eligibleMatches(results) {
  const rows = results.filter(row => row.result !== 'rejected' &&
    (row.result === 'candidate' || row.result === 'shoda' || row.result === 'vydáno') &&
    Number.isFinite(row.benefit));
  return [...rows].sort((a, b) => b.benefit - a.benefit);
}

export function buildBatch(results, { firstSlot = FIRST_SLOT, max = MAX_OBJECTS } = {}) {
  assert.equal(firstSlot, FIRST_SLOT, 'N06 musí používat slotový blok 5640–5767.');
  assert(Number.isSafeInteger(max) && max > 0 && max <= MAX_OBJECTS, 'Neplatný počet slotů N06.');
  const eligible = eligibleMatches(results).slice(0, max);
  assert(eligible.length > 0, 'Inventura nemá žádnou jednoznačnou shodu.');
  assert(eligible.length <= MAX_OBJECTS, 'Překročen limit objektů dlaždice.');
  assert.equal(new Set(eligible.map(row => row.osmId)).size, eligible.length, 'Duplicitní OSM ID ve výběru N06.');
  const buildings = eligible.map((row, index) => ({
    slot: firstSlot + index, id: row.osmId, iprId: row.iprId,
  }));
  assert(buildings.at(-1).slot <= LAST_SLOT, 'Výběr přesahuje slotový blok N06.');
  return { tile: TILE, bounds: BOUNDS, sheets: SHEETS, buildings };
}

export function batchText(batch) {
  const lines = batch.buildings.map(row =>
    `    { "slot": ${row.slot}, "id": ${row.id}, "iprId": ${row.iprId} }`);
  return `{\n  "tile": [${batch.tile.join(', ')}],\n  "bounds": [${batch.bounds.join(', ')}],\n` +
    `  "sheets": [${batch.sheets.map(sheet => JSON.stringify(sheet)).join(', ')}],\n` +
    `  "buildings": [\n${lines.join(',\n')}\n  ]\n}\n`;
}

// Ověří stejný výběr produkčním párováním a vrátí důkazy pro střechy,
// které skutečně zasahují do jediné sousední dlaždice t_-1_4.bin.
export async function deriveBorderProofs(batch, { rawDir, worldDir = join(ROOT, 'public/data/world') } = {}) {
  const terrain = decodeTerrain(readFileSync(join(ROOT, 'public/data/terrain.bin')));
  const { objects: candidates } = await readBuildingSheets(rawDir, batch, terrain.waterLevelAsl);
  const { rows } = matchBuildingWindow(worldDir, batch, candidates, batch.buildings);
  const matches = new Map(rows.map(row => [row.osmIds[0], row]));
  for (const row of batch.buildings) {
    const match = matches.get(row.id);
    assert(match?.status === 'accepted' && match.candidates[0]?.id === row.iprId,
      'Párování neodpovídá výběru pro OSM ' + row.id);
  }
  const objects = acceptedObjects(rows, candidates);
  assert.equal(objects.length, batch.buildings.length, 'Neúplná geometrie výběru.');
  const worldBytes = unpackWorldSync(readFileSync(join(worldDir, OWNER)));
  const worldSha = sha(worldBytes);
  const bySlot = new Map(batch.buildings.map(row => [row.slot, row]));
  const proofs = [];
  for (const object of objects) {
    const files = encodeTiles([object]).map(file => file.file).sort();
    if (files.length === 1) continue;
    assert.deepEqual(files, [OWNER, 't_-1_4.bin'].sort(), 'Neočekávaný přesah IPRB: ' + files.join(', '));
    const row = bySlot.get(object.slot);
    assert(row, 'Chybí vybraný OSM obrys pro IPRB slot ' + object.slot + '.');
    proofs.push({
      slot: object.slot, osm: row.id, ipr: object.id, owner: OWNER, neighbour: 't_-1_4.bin',
      world: worldSha, input: sha(Buffer.from(JSON.stringify(object.faces))), sheet: object.sheet,
    });
  }
  proofs.sort((a, b) => a.slot - b.slot);
  return proofs;
}

export function borderText(proofs) {
  return proofs.length ? JSON.stringify(proofs, null, 2) + '\n' : '[]\n';
}

function option(name, fallback) {
  const value = process.argv.find(arg => arg.startsWith('--' + name + '='))?.slice(name.length + 3);
  return value ? resolve(value) : fallback;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const inventoryPath = option('inventory', resolve(ROOT, '../vysledek/N06/inventura.json'));
  const batchPath = option('batch', resolve(ROOT, 'tools/ipr-3d/batches/t_-1_3.json'));
  const borderPath = option('borders', resolve(ROOT, 'tools/ipr-3d/borders/t_-1_3.json'));
  const rawDir = resolveRawDir(option('raw', join(homedir(), 'data-raw')));
  const report = JSON.parse(readFileSync(inventoryPath, 'utf8'));
  const maxArg = process.argv.find(arg => arg.startsWith('--max='));
  const max = maxArg ? Number(maxArg.slice('--max='.length)) : MAX_OBJECTS;
  const batch = buildBatch(report.results, { max });
  const proofs = await deriveBorderProofs(batch, { rawDir });
  mkdirSync(dirname(batchPath), { recursive: true });
  writeFileSync(batchPath, batchText(batch));
  mkdirSync(dirname(borderPath), { recursive: true });
  writeFileSync(borderPath, borderText(proofs));
  console.log(JSON.stringify({ selected: batch.buildings.length, continuations: proofs.length,
    slots: proofs.map(p => p.slot), batch: batchPath, borders: borderPath }, null, 2));
}
