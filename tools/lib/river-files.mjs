// Úseky Vltavy na disku: podklad z OSM a výšky z DMR 5G zvlášť (jiný zdroj a licence). Používá pipeline, nástroje a testy.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { joinRiver, splitRiver } from '../../src/world/riverPools.mjs';

/** river.json (OSM, ODbL) a river-levels.json (výšky z DMR 5G, CC BY 4.0) do adresáře dat */
export function writeRiver(dir, data) {
  const { river, levels } = splitRiver(data);
  writeFileSync(path.join(dir, 'river.json'), JSON.stringify(river) + '\n');
  writeFileSync(path.join(dir, 'river-levels.json'), JSON.stringify(levels) + '\n');
}

/** oba soubory z adresáře dat spojené stejně jako ve hře */
export function readRiver(dir = 'public/data') {
  const read = (name) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
  const data = joinRiver(read('river.json'), read('river-levels.json'));
  if (!data) throw new Error(`${dir}: river.json a river-levels.json si neodpovídají`);
  return data;
}
