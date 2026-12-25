// Jednorázový převod roads.bin v3 na v4: výšky tunelů (DMR 5G, CC BY 4.0) se přesunou do roads-levels.json.
// Hodnoty jen přesouvá; hrany, cesty i pořadí zůstávají. Nové sestavení píše oba soubory rovnou (tools/patch-letna.mjs).
// Spuštění: node tools/split-roads.mjs [vstupní roads.bin] [výstupní roads.bin]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeRoads } from '../src/data/roadCodec.mjs';
import { readRoads, writeRoads } from './lib/road-files.mjs';

const [input = 'public/data/roads.bin', out = 'public/data/roads.bin'] = process.argv.slice(2);
const source = readFileSync(input);
if (source[4] !== 3) throw new Error(`${input} není ve verzi 3 (je v${source[4]})`);
const d = decodeRoads(source);
const rows = (table, n) => Array.from({ length: n }, (_, i) => Object.fromEntries(Object.entries(table).map(([k, a]) => [k, a[i]])));
writeRoads(out, {
  names: d.names, ways: rows(d.ways, d.ways.id.length), nodes: rows(d.nodes, d.nodes.x.length),
  edges: rows(d.edges, d.edges.a.length).map((e, i) => ({ ...e, tunnel: d.tunnels?.get(i), shape: d.shape.subarray(2 * d.edges.shapeStart[i], 2 * d.edges.shapeStart[i + 1]) })),
});
assert.deepEqual(readRoads(out), d, 'Spojený graf se liší od původního');
console.log(`${out}: ${d.edges.a.length} hran a ${d.tunnels?.size ?? 0} profilů tunelů beze změny hodnot`);
