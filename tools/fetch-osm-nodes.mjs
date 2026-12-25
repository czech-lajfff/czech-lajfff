// Stáhne z OSM (Overpass API) dopravní uzly pro silniční graf: semafory, přechody, STOP a dej přednost.
// Doplňuje data-raw/osm.json (starší snímky tyto uzly neobsahují); novější fetch-osm.mjs je stahuje rovnou.
// Výsledek: data-raw/osm-nodes.json ({ elements }, deterministicky seřazené). Data © OpenStreetMap, ODbL 1.0.
// Použití: node tools/fetch-osm-nodes.mjs [south west north east]
import { writeManifestAfterFetch } from './data-manifest.mjs';
import { completeResult } from './lib/overpass.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { BBOX as PBOX } from './lib/proj.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const B = args.length >= 4 ? args.slice(0, 4).map(Number) : [PBOX.south, PBOX.west, PBOX.north, PBOX.east];
const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const bb = B.join(',');
const query = `[out:json][timeout:180];
(
  node["highway"~"^(traffic_signals|crossing|stop|give_way)$"](${bb});
  node["crossing"="traffic_signals"](${bb});
);
out qt;`;

let json = null;
for (let attempt = 0; attempt < 12 && !json; attempt++) {
  const url = MIRRORS[attempt % MIRRORS.length];
  try {
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(200_000),
      headers: { 'User-Agent': 'prague-life-dev/0.1', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    json = completeResult(await res.json());
  } catch (e) {
    console.warn(`  [${url.split('/')[2]}] ${e.message}`);
    await new Promise((r) => setTimeout(r, Math.min(30000, 4000 * (attempt + 1))));
  }
}
if (!json) throw new Error('Overpass nedostupný');
// jen potřebné tagy (menší soubor), deterministické pořadí
const KEEP = ['highway', 'crossing', 'traffic_signals', 'traffic_signals:direction', 'direction', 'crossing_ref'];
const elements = json.elements
  .filter((e) => e.type === 'node')
  .map((e) => ({ type: 'node', id: e.id, lat: e.lat, lon: e.lon, tags: Object.fromEntries(KEEP.filter((k) => e.tags?.[k] !== undefined).map((k) => [k, e.tags[k]])) }))
  .sort((a, b) => a.id - b.id);
await mkdir('data-raw', { recursive: true });
await writeFile('data-raw/osm-nodes.json', JSON.stringify({ elements }));
const cnt = elements.reduce((m, e) => ((m[e.tags.highway ?? 'jiné'] = (m[e.tags.highway ?? 'jiné'] || 0) + 1), m), {});
console.log(`[osm-nodes] ${elements.length} uzlů`, cnt);

await writeManifestAfterFetch();
