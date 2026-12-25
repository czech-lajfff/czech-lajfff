// Skutečné hydranty ve výřezu města pro misi hasičů. Data © přispěvatelé OpenStreetMap, ODbL 1.0.
// Použití: node tools/fetch-osm-hydrants.mjs [--in=soubor s odpovědí Overpassu]
// Výsledek src/missions/hydrants.json: [x, z, 1 = nadzemní / 0 = podzemní] v metrech od Staroměstského náměstí.
import { readFile, writeFile } from 'node:fs/promises';
import { completeResult } from './lib/overpass.mjs';
import { BBOX, round1, toLocal } from './lib/proj.mjs';

const input = process.argv.find(a => a.startsWith('--in='))?.slice(5);
const query = `[out:json][timeout:60];node["emergency"="fire_hydrant"](${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east});out body;`;
let json;
if (input) json = completeResult(JSON.parse(await readFile(input, 'utf8')));
else {
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', signal: AbortSignal.timeout(90_000),
    headers: { 'User-Agent': 'osm-extract/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  json = completeResult(await res.json());
}
// Nástěnné hydranty a sací místa potřebují jinou obsluhu, proto se vynechávají; neuvedený typ je v Praze obvykle podzemní.
const TYPES = { pillar: 1, underground: 0, undefined: 0 };
const list = json.elements.filter(e => e.tags['fire_hydrant:type'] in TYPES && e.tags['disused'] !== 'yes')
  .sort((a, b) => a.id - b.id)
  .map(e => { const [x, z] = toLocal(e.lat, e.lon); return [round1(x), round1(z), TYPES[e.tags['fire_hydrant:type']]]; });
if (list.length < 100) throw new Error(`Podezřele málo hydrantů: ${list.length}`);
await writeFile('src/missions/hydrants.json', '[\n' + list.map(h => JSON.stringify(h)).join(',\n') + '\n]\n');
console.log(`${list.length} hydrantů, z toho ${list.filter(h => h[2]).length} nadzemních; stav OSM ${json.osm3s?.timestamp_osm_base}`);
