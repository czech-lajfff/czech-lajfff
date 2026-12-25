// Jednorázový doplněk k hlavnímu snímku, který nemá uzly stolů a relace hřišť.
// OSM © OpenStreetMap contributors, ODbL 1.0; výsledek patří do data-raw/, nikoli do commitu.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { BBOX } from './lib/proj.mjs';
import { completeResult } from './lib/overpass.mjs';
import { PITCH_SNAPSHOT } from './lib/pitches.mjs';

const out = process.argv.find((arg) => arg.startsWith('--out='))?.slice(6) ?? 'data-raw/osm-pitches.json';
const bb = [BBOX.south, BBOX.west, BBOX.north, BBOX.east].join(',');
const query = `[out:json][timeout:120][date:"${PITCH_SNAPSHOT}"];
(
  node["leisure"="pitch"]["sport"="table_tennis"](${bb});
  relation["leisure"="pitch"]["sport"](${bb});
);
out geom;`;
let json;
for (const mirror of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
  try {
    const res = await fetch(mirror, {
      method: 'POST', signal: AbortSignal.timeout(140_000),
      headers: { 'User-Agent': 'osm-extract/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    json = completeResult(await res.json());
    break;
  } catch (e) { console.warn(mirror, e.message); }
}
if (!json) throw new Error('Nepodařilo se stáhnout historický doplněk hřišť');
const elements = json.elements.sort((a, b) => a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id);
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ snapshot: PITCH_SNAPSHOT, elements }));
console.log(`[osm-pitches] ${elements.length} prvků → ${out}`);
