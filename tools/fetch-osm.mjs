// Stáhne OSM data pro herní oblast přes Overpass API po dlaždicích (POST, retry, zrcadla).
// Výsledek: data-raw/osm.json (sloučené, deduplikované podle type/id) + data-raw/osm-meta.json (datum, bbox).
// Použití: node tools/fetch-osm.mjs [south west north east] [--grid=N] [--concurrency=N]
// Výchozí bbox je BBOX z tools/lib/proj.mjs. Dlaždice se cachují v data-raw/tiles/ (klíč = bbox + mřížka + otisk dotazu),
// takže přerušené stahování lze pustit znovu. Overpass nepřetěžujeme: max. 2 souběžné dotazy, pauza mezi
// dotazy a exponenciální backoff; zrcadlo, které selže, dostane trest a další pokus jde jinam.
import { writeManifestAfterFetch } from './data-manifest.mjs';
import { completeResult, cachedResult, queryHash } from './lib/overpass.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { BBOX as PBOX } from './lib/proj.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const opt = (name, def) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? Number(a.split('=')[1]) : def; };
const GRID = opt('grid', 8);
const BBOX = args.length >= 4 ? args.slice(0, 4).map(Number) : [PBOX.south, PBOX.west, PBOX.north, PBOX.east];
const MIRRORS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const CONCURRENCY = Math.min(3, opt('concurrency', 2));
/** trestné body zrcadel (vyšší = horší), volí se zrcadlo s nejnižším */
const penalty = new Map(MIRRORS.map((m, i) => [m, i * 0.1]));
const pickMirror = () => [...penalty.entries()].sort((a, b) => a[1] - b[1])[0][0];

const q = (b) => `[out:json][timeout:180];
(
  way["building"](${b});
  relation["building"](${b});
  way["building:part"](${b});
  way["highway"](${b});
  way["railway"~"^(tram|rail|subway|funicular|light_rail|narrow_gauge)$"](${b});
  way["aerialway"](${b});
  way["natural"="water"](${b});
  relation["natural"="water"](${b});
  way["waterway"~"^(river|canal|stream|riverbank)$"](${b});
  nwr["waterway"~"^(weir|dam|lock_gate)$"](${b});
  way["lock"="yes"](${b});
  way["man_made"~"^(bridge|pier)$"](${b});
  way["leisure"~"^(park|garden|pitch|playground)$"](${b});
  relation["leisure"~"^(park|garden)$"](${b});
  way["landuse"~"^(grass|forest|meadow|cemetery|vineyard|orchard|recreation_ground)$"](${b});
  relation["landuse"~"^(grass|forest|meadow|cemetery)$"](${b});
  way["natural"~"^(wood|scrub|grassland)$"](${b});
  node["railway"~"^(subway_entrance|tram_stop|station|halt)$"](${b});
  node["public_transport"~"^(stop_position|platform)$"](${b});
  node["amenity"~"^(restaurant|pub|bar|cafe|fast_food|fuel|bank|pharmacy|theatre|cinema|bicycle_rental|taxi|ferry_terminal|place_of_worship)$"](${b});
  node["shop"](${b});
  node["tourism"](${b});
  way["tourism"](${b});
  node["historic"](${b});
  node["highway"~"^(traffic_signals|crossing|stop|give_way)$"](${b});
  node["natural"="tree"](${b});
);
out geom qt;`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchTile(query, file) {
  const cached = await cachedResult(file);
  if (cached) return cached;
  for (let attempt = 0; attempt < 10; attempt++) {
    const url = pickMirror();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 200_000);
      const res = await fetch(url, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'User-Agent': 'prague-life-dev/0.1', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const json = completeResult(JSON.parse(text));
      await writeFile(file, text);
      penalty.set(url, Math.max(0, penalty.get(url) - 0.5));
      await sleep(1500);
      return json;
    } catch (e) {
      console.warn(`  [${url.split('/')[2]}] ${e.message}`);
      penalty.set(url, penalty.get(url) + (/HTTP 429|HTTP 504/.test(e.message) ? 1 : 3));
      await sleep(Math.min(60_000, 3000 * 2 ** attempt) * (0.75 + Math.random() * 0.5));
    }
  }
  throw new Error('Stažení dlaždice selhalo: ' + file);
}

await mkdir('data-raw/tiles', { recursive: true });
const [S, W, N, E] = BBOX;
const dLat = (N - S) / GRID, dLon = (E - W) / GRID;
const key = BBOX.map((v) => v.toFixed(3)).join('_');
const merged = new Map();
const jobs = [];
for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) jobs.push([i, j]);
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const [i, j] = jobs[next++];
    const b = [S + i * dLat, W + j * dLon, S + (i + 1) * dLat, W + (j + 1) * dLon].map((v) => v.toFixed(5)).join(',');
    const query = q(b);
    const file = `data-raw/tiles/osm_${key}_${GRID}_${i}_${j}_${queryHash(query)}.json`;
    const json = await fetchTile(query, file);
    for (const el of json.elements) merged.set(el.type + el.id, el);
    console.log(`[osm] dlaždice ${i},${j} (${b}): ${json.elements.length} el.`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
// deterministické pořadí (nezávislé na pořadí dokončení dlaždic)
const elements = [...merged.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
await writeFile('data-raw/osm.json', JSON.stringify({ elements }));
await writeFile('data-raw/osm-meta.json', JSON.stringify({ bbox: BBOX, fetched: new Date().toISOString(), count: elements.length, source: 'OpenStreetMap via Overpass API, ODbL 1.0' }, null, 2));
console.log(`[osm] celkem ${elements.length} elementů`);

await writeManifestAfterFetch();
