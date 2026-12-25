// Po pilotu a D1–D6 je každý další výběr samostatný soubor. Do hry jde jen souhrnný registr.
import { readFileSync, readdirSync } from 'node:fs';
import { IPR3_MAX_OBJECTS } from '../../src/data/ipr3dCodec.mjs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { resolveBuildingBatches } from './legacy-batches.mjs';
import { buildingSheetSources } from './building-sheets.mjs';
import { SOURCES } from './sources.mjs';

const directory = new URL('./batches/', import.meta.url);
const exact = (obj, keys) => obj && Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
const positive = n => Number.isSafeInteger(n) && n > 0;

export function parseBatch(name, value) {
  const { tile, bounds, sheets, buildings } = value ?? {};
  if (!exact(value, ['tile', 'bounds', 'sheets', 'buildings']) ||
      !Array.isArray(tile) || tile.length !== 2 || !tile.every(Number.isSafeInteger) ||
      name !== tileFile(...tile).replace('.bin', '.json') ||
      !Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
      bounds[0] >= bounds[2] || bounds[1] >= bounds[3] ||
      !Array.isArray(sheets) || !sheets.length || !Array.isArray(buildings) ||
      !buildings.length || buildings.length > IPR3_MAX_OBJECTS) throw new Error(`Neplatná dávka IPR ${name}.`);
  let previous = 0;
  for (const row of buildings) {
    const pair = positive(row?.secondIprId) && row.iprId < row.secondIprId;
    if (!exact(row, positive(row?.secondOsmId) ? ['slot', 'id', 'iprId', 'secondOsmId'] : pair ? ['slot', 'id', 'iprId', 'secondIprId'] : ['slot', 'id', 'iprId']) || ![row.id, row.iprId, row.slot].every(positive) ||
        row.slot <= previous || row.slot > 65535) throw new Error(`Neplatná vazba nebo pořadí slotů v ${name}.`);
    previous = row.slot;
  }
  return value;
}

// Výběr jmenuje listy se střechami. V lemu Petřína zasahuje obálka
// dalšího archivu, který musí také soutěžit o shody před vydáním.
const extraSheets = {
  't_-4_0.json': ['58-1'],
  't_-4_1.json': ['57-2'],
};

export function batchCatalog() {
  const paths = [], batches = [], inputs = { ...SOURCES };
  for (const name of readdirSync(directory).filter(n => n.endsWith('.json')).sort()) {
    const batch = parseBatch(name, JSON.parse(readFileSync(new URL(name, directory))));
    if (extraSheets[name]) batch.sheets = [...new Set([...batch.sheets, ...extraSheets[name]])];
    for (const source of buildingSheetSources(batch)) {
      if (source.sheet !== '57-1') inputs[source.sheet] = source;
    }
    paths.push('tools/ipr-3d/batches/' + name);
    batches.push(batch);
  }
  return { ...resolveBuildingBatches(batches), batches, inputs, paths };
}

export function registryText(registry) {
  const tiles = Object.entries(registry).map(([file, entries]) => {
    const rows = entries.map(({ slot, id, iprId, secondIprId, secondOsmId }) =>
      `    { "slot": ${slot}, "id": ${id}${iprId === undefined ? '' : ', "iprId": ' + iprId}${secondIprId ? ', "secondIprId": ' + secondIprId : ''}${secondOsmId ? ', "secondOsmId": ' + secondOsmId : ''} }`);
    return `  "${file}": [\n${rows.join(',\n')}\n  ]`;
  });
  return `{\n${tiles.join(',\n')}\n}\n`;
}
