// Jednorázový převod: starý společný river.json rozdělí na river.json (OSM, ODbL) a river-levels.json (výšky z DMR 5G, CC BY 4.0).
// Hodnoty jen přesouvá, nic nepočítá. Nové přestavby píší oba soubory rovnou (tools/build-terrain.mjs).
// Spuštění: node tools/split-river.mjs [vstupní river.json] [výstupní adresář]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readRiver, writeRiver } from './lib/river-files.mjs';

const [input = 'public/data/river.json', out = 'public/data'] = process.argv.slice(2);
const { note, ...source } = JSON.parse(readFileSync(input, 'utf8'));
if (source.datum === undefined) throw new Error(`${input} už je rozdělený`);
writeRiver(out, source);
assert.equal(JSON.stringify(readRiver(out)), JSON.stringify(source), 'Spojená data se liší od původních');
console.log(`river.json + river-levels.json → ${out}, ${source.pools.length} úseků beze změny hodnot`);
