// OSM (ODbL): reprodukce seznamu průchodů v centru. Použije existující osy z base.bin, ne nové souřadnice.
import { readFile, writeFile } from 'node:fs/promises';
import { decodeBase } from '../src/data/worldCodec.mjs';
import { completeResult } from './lib/overpass.mjs';

const query = '[out:json][timeout:35];way["highway"]["tunnel"="building_passage"](50.073,14.407,50.096,14.442);out geom;';
const endpoint = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const [input, output = 'src/data/passageIds.json'] = process.argv.slice(2);
const source = input ? await readFile(input, 'utf8') : await fetch(endpoint + '?data=' + encodeURIComponent(query), {
  headers: { 'User-Agent': 'docs-reference-check/1.0' },
  signal: AbortSignal.timeout(90_000),
}).then(async (r) => {
  if (!r.ok) throw new Error(`Overpass: HTTP ${r.status}`);
  return r.text();
});
const raw = completeResult(JSON.parse(source));
const base = decodeBase(await readFile('public/data/world/base.bin'));
const known = new Set(base.passages.filter((r) => !r.arc && !r.bridge && (r.layer ?? 0) === 0).map((r) => r.id));
const walking = new Set(['service', 'footway', 'pedestrian', 'path', 'corridor', 'steps', 'living_street', 'residential']);
const ids = raw.elements.filter(({ type, id, tags: t }) => type === 'way' && known.has(id) && t?.tunnel === 'building_passage' &&
  walking.has(t.highway) && !['private', 'no', 'customers', 'destination'].includes(t.foot ?? t.access) &&
  !t.location && (!t.layer || t.layer === '0') && (!t.level || t.level === '0') && (!t.indoor || t.level === '0')
).map((r) => r.id);
const ordered = [...new Set(ids)].sort((a, b) => a - b);
const rows = [];
for (let i = 0; i < ordered.length; i += 8) rows.push('  ' + ordered.slice(i, i + 8).join(', '));
await writeFile(output, '[\n' + rows.join(',\n') + '\n]\n');
console.log(`${ordered.length} průchodů, stav OSM ${raw.osm3s?.timestamp_osm_base}`);
