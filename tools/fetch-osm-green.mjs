// Stáhne z OSM (Overpass API) liniovou a drobnou zeleň: stromořadí, živé ploty, záhony a keře. Doplňuje data-raw/osm.json,
// který má jen jednotlivé stromy a plochy parků.
// Výsledek: data-raw/osm-green.json ({ elements } s geometrií, deterministicky seřazené). Data © OpenStreetMap, ODbL 1.0.
// Použití: node tools/fetch-osm-green.mjs [south west north east] [--out=data-raw/osm-green.json]
import { writeManifestAfterFetch } from './data-manifest.mjs';
import { completeResult } from './lib/overpass.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { BBOX as PBOX } from './lib/proj.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? 'data-raw/osm-green.json';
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
  way["natural"="tree_row"](${bb});
  way["barrier"="hedge"](${bb});
  way["landuse"="flowerbed"](${bb});
  relation["landuse"="flowerbed"](${bb});
  way["natural"="shrubbery"](${bb});
  node["natural"="shrub"](${bb});
);
out geom qt;`;

let json = null;
for (let attempt = 0; attempt < 12 && !json; attempt++) {
  const url = MIRRORS[attempt % MIRRORS.length];
  try {
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(200_000),
      headers: { 'User-Agent': 'osm-extract/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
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
const KEEP = ['natural', 'barrier', 'landuse', 'area', 'leaf_type', 'leaf_cycle', 'genus', 'species', 'taxon', 'height'];
const elements = json.elements
  .map((e) => ({ ...e, bounds: undefined, nodes: undefined, tags: Object.fromEntries(KEEP.filter((k) => e.tags?.[k] !== undefined).map((k) => [k, e.tags[k]])) }))
  .sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify({ elements }));
const cnt = elements.reduce((m, e) => { const k = `${e.type} ${e.tags.natural ?? e.tags.barrier ?? e.tags.landuse}`; m[k] = (m[k] || 0) + 1; return m; }, {});
console.log(`[osm-green] ${elements.length} prvků`, cnt);

await writeManifestAfterFetch();
