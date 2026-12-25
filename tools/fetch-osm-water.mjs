// Stáhne z OSM (Overpass API) vodní stavby pro úseky hladiny Vltavy (#31): jezy, vrata plavebních komor,
// hráze a plavební komory (waterway=weir|dam|lock_gate, lock=yes). Starší snímky data-raw/osm.json je
// neobsahují; novější fetch-osm.mjs je stahuje rovnou.
// Výsledek: data-raw/osm-water.json ({ elements } s geometrií, deterministicky seřazené). Data © OpenStreetMap, ODbL 1.0.
// Použití: node tools/fetch-osm-water.mjs [south west north east]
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
const query = `[out:json][timeout:120];
(
  nwr["waterway"~"^(weir|dam|lock_gate)$"](${bb});
  way["lock"="yes"](${bb});
);
out geom qt;`;

let json = null;
for (let attempt = 0; attempt < 12 && !json; attempt++) {
  const url = MIRRORS[attempt % MIRRORS.length];
  try {
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(150_000),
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
// jen potřebné tagy, geometrie zaokrouhlená na 1e-7°, deterministické pořadí
const KEEP = ['waterway', 'lock', 'name', 'ref', 'lock_name', 'operator', 'wikidata', 'seamark:type'];
const r7 = (v) => Math.round(v * 1e7) / 1e7;
const elements = json.elements
  .filter((e) => e.type === 'node' || (e.type === 'way' && e.geometry))
  .map((e) => {
    const tags = Object.fromEntries(KEEP.filter((k) => e.tags?.[k] !== undefined).map((k) => [k, e.tags[k]]));
    return e.type === 'node'
      ? { type: 'node', id: e.id, lat: r7(e.lat), lon: r7(e.lon), tags }
      : { type: 'way', id: e.id, tags, geometry: e.geometry.map((g) => ({ lat: r7(g.lat), lon: r7(g.lon) })) };
  })
  .sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
await mkdir('data-raw', { recursive: true });
await writeFile('data-raw/osm-water.json', JSON.stringify({ elements }));
const cnt = elements.reduce((m, e) => ((m[e.tags.waterway ?? (e.tags.lock ? 'lock' : 'jiné')] = (m[e.tags.waterway ?? (e.tags.lock ? 'lock' : 'jiné')] || 0) + 1), m), {});
console.log(`[osm-water] ${elements.length} prvků`, cnt);

await writeManifestAfterFetch();
