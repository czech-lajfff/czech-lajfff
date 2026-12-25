// Surové vstupy pipeline z jednoho výřezu Geofabrik (OSM PBF) místo mnoha dotazů na Overpass.
// Soubory mají stejný tvar i stejný výběr značek jako výstupy fetch-osm*.mjs, takže je čtou nezměněné build-*.mjs.
// Hodí se pro nové části města: jeden dávno pořízený snímek celé Prahy, žádné opakované stahování.
// Data © přispěvatelé OpenStreetMap, ODbL 1.0. Bez sítě a deterministicky (stejný PBF = stejné bajty).
// Použití: node tools/osm-from-pbf.mjs --pbf=praha-RRMMDD.osm.pbf --out=adresář --bbox=J,Z,S,V [--sets=osm,green,…] [--ground]
// --ground přidá do osm.json i parkoviště, dráhy, průmysl, stavby a zahrádkové osady. Dnešní město je má zvlášť
// v tools/data/ground-areas.json.gz; nové území takový doplněk nemá, build-world.mjs je pak vezme rovnou z osm.json.
import { mkdir, open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { groundArea } from './lib/groundArea.mjs';
import { FUEL_SNAPSHOT } from './lib/fuelSnapshot.mjs';
import { PITCH_SNAPSHOT } from './lib/pitches.mjs';
import { lineHits, readPbf } from './lib/osmPbf.mjs';

const is = (...values) => { const s = new Set(values); return (v) => s.has(v); };
const POI = is('restaurant', 'pub', 'bar', 'cafe', 'fast_food', 'fuel', 'bank', 'pharmacy', 'theatre', 'cinema', 'bicycle_rental', 'taxi', 'ferry_terminal', 'place_of_worship');
const RAIL = is('tram', 'rail', 'subway', 'funicular', 'light_rail', 'narrow_gauge');
const WEIR = is('weir', 'dam', 'lock_gate');
const CROSSING = is('traffic_signals', 'crossing', 'stop', 'give_way');
const PEDESTRIAN = is('pedestrian', 'footway');
const FURNITURE = is('bench', 'waste_basket', 'bicycle_parking', 'drinking_water', 'recycling');
const pick = (tags, keys) => Object.fromEntries(keys.filter((k) => tags[k] !== undefined).map((k) => [k, tags[k]]));

/** Výběr prvků; značky a výsledný tvar odpovídají dotazům stejnojmenných fetch-osm*.mjs. */
export const SETS = {
  // fetch-osm.mjs
  osm: {
    file: 'osm.json',
    node: (t) => is('subway_entrance', 'tram_stop', 'station', 'halt')(t.railway) || is('stop_position', 'platform')(t.public_transport)
      || POI(t.amenity) || t.shop || t.tourism || t.historic || CROSSING(t.highway) || t.natural === 'tree' || WEIR(t.waterway),
    way: (t) => t.building || t['building:part'] || t.highway || RAIL(t.railway) || t.aerialway || is('water', 'wood', 'scrub', 'grassland')(t.natural)
      || is('river', 'canal', 'stream', 'riverbank')(t.waterway) || WEIR(t.waterway) || t.lock === 'yes' || is('bridge', 'pier')(t.man_made)
      || is('park', 'garden', 'pitch', 'playground')(t.leisure) || t.tourism
      || is('grass', 'forest', 'meadow', 'cemetery', 'vineyard', 'orchard', 'recreation_ground')(t.landuse),
    relation: (t) => t.building || t.natural === 'water' || WEIR(t.waterway) || is('park', 'garden')(t.leisure)
      || is('grass', 'forest', 'meadow', 'cemetery')(t.landuse),
  },
  // fetch-osm-green.mjs
  green: {
    file: 'osm-green.json',
    node: (t) => t.natural === 'shrub',
    way: (t) => t.natural === 'tree_row' || t.barrier === 'hedge' || t.landuse === 'flowerbed' || t.natural === 'shrubbery',
    relation: (t) => t.landuse === 'flowerbed',
    tags: (t) => pick(t, ['natural', 'barrier', 'landuse', 'area', 'leaf_type', 'leaf_cycle', 'genus', 'species', 'taxon', 'height']),
  },
  // fetch-osm-street.mjs
  street: {
    file: 'osm-street.json',
    node: (t) => FURNITURE(t.amenity) || t.leisure === 'dog_park' || /(^|;)excrement_bags(;|$)/.test(t.vending ?? '') || t.leisure === 'picnic_table'
      || t.barrier === 'bollard' || t.advertising === 'column' || (t.amenity === 'shelter' && t.shelter_type === 'public_transport')
      || t.highway === 'bus_stop' || t.leisure === 'outdoor_seating',
    way: (t) => (t.place === 'square' && !t.highway) || t.leisure === 'dog_park' || (t.amenity === 'shelter' && t.shelter_type === 'public_transport')
      || t.leisure === 'outdoor_seating',
    relation: (t) => t.place === 'square' || (t.highway === 'pedestrian' && t.type === 'multipolygon') || PEDESTRIAN(t['area:highway']) || t.leisure === 'dog_park',
    tags: (t) => {
      const out = pick(t, ['place', 'highway', 'area', 'area:highway', 'type', 'amenity', 'leisure', 'barrier', 'advertising', 'shelter', 'shelter_type',
        'vending', 'access', 'bench', 'backrest', 'covered', 'seasonal', 'recycling_type', 'bicycle_parking', 'capacity', 'public_transport', 'bus', 'tram',
        'trolleybus', 'direction']);
      if ((t.place === 'square' || t.highway === 'pedestrian' || t['area:highway']) && t.name) out.name = t.name;
      return out;
    },
  },
  // fetch-osm-nodes.mjs
  nodes: { file: 'osm-nodes.json', node: (t) => CROSSING(t.highway) || t.crossing === 'traffic_signals' },
  // obrubníky na přechodech; Overpass je už ke dni snímku nevrátí, proto jen z výřezu Geofabrik
  kerbs: {
    file: 'osm-kerbs.json', head: { snapshot: '2026-12-01' },
    node: (t) => (t.kerb && t.kerb !== 'no') || t.barrier === 'kerb', tags: (t) => pick(t, ['kerb', 'barrier']),
  },
  // fetch-osm-addr.mjs
  addr: {
    file: 'osm-addr.json', head: { snapshot: '2026-12-01T00:00:00Z' },
    node: (t) => t['addr:conscriptionnumber'] || t['addr:streetnumber'] || t['addr:housenumber'] || (t.entrance && t.entrance !== 'no'),
    tags: (t) => pick(t, ['addr:conscriptionnumber', 'addr:streetnumber', 'addr:housenumber', 'addr:street', 'addr:place', 'entrance']),
  },
  // fetch-osm-pitches.mjs
  pitches: {
    file: 'osm-pitches.json', head: { snapshot: PITCH_SNAPSHOT },
    node: (t) => t.leisure === 'pitch' && t.sport === 'table_tennis',
    relation: (t) => t.leisure === 'pitch' && t.sport,
  },
  // fetch-osm-water.mjs
  water: {
    file: 'osm-water.json',
    node: (t) => WEIR(t.waterway), way: (t) => WEIR(t.waterway) || t.lock === 'yes',
    tags: (t) => pick(t, ['waterway', 'lock', 'name', 'ref', 'lock_name', 'operator', 'wikidata', 'seamark:type']),
  },
};
/** Sada doplněná o povrchy, které tools/lib/groundArea.mjs umí převést (tools/extract-ground-areas.mjs). */
export const withGround = (set) => ({ ...set, way: (t) => set.way(t) || groundArea(t), relation: (t) => set.relation(t) || groundArea(t) });
// Čerpací stanice (fetch-osm-fuel.mjs) vybírá i střechy do 100 m od stanice; doplněk je zvlášť v selectFuel().
const FUEL_KEEP = ['amenity', 'building', 'building:part', 'man_made', 'type', 'location', 'tunnel',
  'height', 'min_height', 'building:levels', 'building:min_level', 'roof:levels'];

const relationElement = (r, pbf) => ({
  type: 'relation', id: r.id, tags: r.tags,
  members: r.members.filter((m) => m.type === 'way' && pbf.ways.has(m.ref))
    .map((m) => ({ type: 'way', ref: m.ref, role: m.role, geometry: pbf.wayGeometry(pbf.ways.get(m.ref)) })),
});
const inBox = (p, [S, W, N, E]) => p.lat >= S && p.lat <= N && p.lon >= W && p.lon <= E;

/** Prvky jedné sady ve výřezu, seřazené jako ve výstupech fetch-osm*.mjs (typ, id). */
export function select(pbf, set, box) {
  const shape = (el) => (set.tags ? { ...el, tags: set.tags(el.tags) } : el);
  const nodes = [], relations = [], ways = [];
  if (set.node) for (const n of pbf.taggedNodes()) if (inBox(n, box) && set.node(n.tags)) nodes.push(shape(n));
  if (set.relation) for (const r of pbf.relations) {
    if (!r.tags || !set.relation(r.tags)) continue;
    const el = relationElement(r, pbf);
    if (el.members.some((m) => lineHits(m.geometry, box))) relations.push(shape(el));
  }
  if (set.way) for (const w of pbf.ways.values()) {
    if (!w.tags || !set.way(w.tags)) continue;
    const geometry = pbf.wayGeometry(w);
    if (geometry.length && lineHits(geometry, box)) ways.push(shape({ type: 'way', id: w.id, nodes: pbf.wayRefs(w), geometry, tags: w.tags }));
  }
  const byId = (a, b) => a.id - b.id;
  return [...nodes.sort(byId), ...relations.sort(byId), ...ways.sort(byId)];
}

/** Stanice ve výřezu a zastřešení do 100 m od nich. */
export function selectFuel(pbf, box) {
  const stations = select(pbf, { node: (t) => t.amenity === 'fuel', way: (t) => t.amenity === 'fuel', relation: (t) => t.amenity === 'fuel' }, box);
  const points = stations.flatMap((e) => (e.type === 'node' ? [[e.lat, e.lon]] : (e.geometry ?? e.members.flatMap((m) => m.geometry)).map((g) => [g.lat, g.lon])));
  const dLat = 100 / 111_200, near = (g) => points.some(([lat, lon]) => Math.hypot(g.lat - lat, (g.lon - lon) * Math.cos((lat * Math.PI) / 180)) <= dLat);
  const roof = (t) => t.building === 'roof' || t.man_made === 'canopy';
  const wide = [box[0] - 0.01, box[1] - 0.01, box[2] + 0.01, box[3] + 0.01];
  const seen = new Set(stations.map((e) => e.type + e.id));
  const roofs = select(pbf, { way: roof, relation: roof }, wide).filter((e) => !seen.has(e.type + e.id)
    && (e.geometry ?? e.members.flatMap((m) => m.geometry)).some(near));
  return [...stations, ...roofs].map((e) => ({ ...e, nodes: undefined, tags: pick(e.tags, FUEL_KEEP) }))
    .sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
}

/** Zápis po prvcích: celá Praha se do jednoho řetězce JSON nevejde. */
async function writeElements(file, head, elements) {
  const out = await open(file, 'w');
  try {
    let chunk = JSON.stringify({ ...head, elements: [] }).slice(0, -2);
    for (let i = 0; i < elements.length; i++) {
      chunk += (i ? ',\n' : '') + JSON.stringify(elements[i]);
      if (chunk.length > 1 << 24) { await out.write(chunk); chunk = ''; }
    }
    await out.write(chunk + ']}');
  } finally { await out.close(); }
}

async function main() {
  const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
  const file = arg('pbf'), out = arg('out'), box = arg('bbox')?.split(',').map(Number);
  if (!file || !out || box?.length !== 4 || !box.every(Number.isFinite) || !(box[0] < box[2] && box[1] < box[3]))
    throw new Error('Použití: node tools/osm-from-pbf.mjs --pbf=soubor --out=adresář --bbox=J,Z,S,V [--sets=osm,green,…] [--ground]');
  const wanted = arg('sets', [...Object.keys(SETS), 'fuel'].join(',')).split(',');
  for (const name of wanted) if (name !== 'fuel' && !SETS[name]) throw new Error(`Neznámá sada: ${name}`);
  const ground = process.argv.includes('--ground');
  const pbf = await readPbf(file);
  console.log(`[pbf] ${path.basename(file)} ${pbf.timestamp ?? 'bez času'}: uzly ${pbf.counts.nodes}, cesty ${pbf.counts.ways}, relace ${pbf.counts.relations}`);
  await mkdir(out, { recursive: true });
  for (const name of wanted) {
    const set = name === 'fuel' ? { file: 'osm-fuel.json', head: { snapshot: FUEL_SNAPSHOT } } : ground && name === 'osm' ? withGround(SETS.osm) : SETS[name];
    const elements = name === 'fuel' ? selectFuel(pbf, box) : select(pbf, set, box);
    await writeElements(path.join(out, set.file), set.head, elements);
    if (name === 'osm') await writeFile(path.join(out, 'osm-meta.json'), JSON.stringify({ bbox: box, fetched: pbf.timestamp, count: elements.length,
      source: `OpenStreetMap / Geofabrik ${path.basename(file)}, ODbL 1.0` }, null, 2));
    console.log(`[pbf] ${set.file}: ${elements.length} prvků`);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
