// Stáhne z OSM (Overpass API) náměstí a pěší plochy vedené jako relace (data-raw/osm.json má z relací jen budovy, vodu
// a parky, takže chybí Staroměstské, Václavské, Malostranské náměstí a další) a ulični mobiliář: lavičky, koše,
// stojany na kola, pítka, sloupky, reklamní sloupy, přístřešky zastávek a zahrádky.
// Výsledek: data-raw/osm-street.json ({ elements } s geometrií, deterministicky seřazené). Data © OpenStreetMap, ODbL 1.0.
// Použití: node tools/fetch-osm-street.mjs [south west north east] [--out=data-raw/osm-street.json]
import { writeManifestAfterFetch } from './data-manifest.mjs';
import { completeResult } from './lib/overpass.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { BBOX as PBOX } from './lib/proj.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? 'data-raw/osm-street.json';
const B = args.length >= 4 ? args.slice(0, 4).map(Number) : [PBOX.south, PBOX.west, PBOX.north, PBOX.east];
const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const bb = B.join(',');
const query = `[out:json][timeout:240];
(
  relation["place"="square"](${bb});
  way["place"="square"][!"highway"](${bb});
  relation["highway"="pedestrian"]["type"="multipolygon"](${bb});
  relation["area:highway"~"^(pedestrian|footway)$"](${bb});
  node["amenity"~"^(bench|waste_basket|bicycle_parking|drinking_water|recycling)$"](${bb});
  nwr["leisure"="dog_park"](${bb});
  node["vending"~"(^|;)excrement_bags(;|$)"](${bb});
  node["leisure"="picnic_table"](${bb});
  node["barrier"="bollard"](${bb});
  node["advertising"="column"](${bb});
  nw["amenity"="shelter"]["shelter_type"="public_transport"](${bb});
  node["highway"="bus_stop"](${bb});
  nw["leisure"="outdoor_seating"](${bb});
);
out geom qt;`;

let json = null;
for (let attempt = 0; attempt < 12 && !json; attempt++) {
  const url = MIRRORS[attempt % MIRRORS.length];
  try {
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(260_000),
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
// jen potřebné tagy (menší soubor, bez jmen provozoven), deterministické pořadí
const KEEP = ['place', 'highway', 'area', 'area:highway', 'type', 'amenity', 'leisure', 'barrier', 'advertising', 'shelter', 'shelter_type',
  'vending', 'access', 'bench', 'backrest', 'covered', 'seasonal', 'recycling_type', 'bicycle_parking', 'capacity', 'public_transport', 'bus', 'tram', 'trolleybus',
  'direction'];
const named = (t) => t.place === 'square' || t.highway === 'pedestrian' || t['area:highway'];
const elements = json.elements
  .map((e) => {
    const t = e.tags ?? {};
    const tags = Object.fromEntries(KEEP.filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
    if (named(t) && t.name) tags.name = t.name;
    const o = { ...e, bounds: undefined, nodes: undefined, tags };
    // členy relace: jen geometrie vnějších a vnitřních obrysů
    if (o.members) o.members = o.members.filter((m) => m.type === 'way' && m.geometry).map((m) => ({ type: m.type, ref: m.ref, role: m.role, geometry: m.geometry }));
    return o;
  })
  .sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify({ elements }));
const kind = (t) => (t.place ? 'place=' + t.place : t.highway ? 'highway=' + t.highway : t['area:highway'] ? 'area:highway' : t.amenity ?? t.leisure ?? t.barrier ?? (t.advertising ? 'advertising' : '?'));
const cnt = elements.reduce((m, e) => { const k = `${e.type} ${kind(e.tags)}`; m[k] = (m[k] || 0) + 1; return m; }, {});
console.log(`[osm-street] ${elements.length} prvků`, cnt);

await writeManifestAfterFetch();
