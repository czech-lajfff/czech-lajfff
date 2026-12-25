// Historický doplněk OSM osm-platforms.json → ověřené tramvajové hrany (offline).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { toLocal } from './lib/proj.mjs';
import { PLATFORM_SNAPSHOT } from './fetch-osm-platforms.mjs';

// První ověřené lokality: Vodičkova, Veletržní palác, Spálená, Lazarská,
// Karlovo náměstí a I. P. Pavlova. Další lze přidat bez změny vykreslovacího pravidla.
const reviewed = new Set([
  155559867, 155559876, 193938047, 486034051, 150818847, 150818852,
  1059218642, 1059218643, 1562213005, 150537301, 150818811, 141131940, 150473961,
  // Ostrůvky mezi kolejí a vozovkou (56), které se po zúžení vozovek vejdou: hrana 1,2–2,6 m od osy koleje, za zadní
  // hranou do 3 m vozovka, ve vozovce nejvýš 8 % obrysu, délka aspoň 20 m (docs/visuals/nastupni-hrany.md).
  79085417, 122836231, 122836234, 122836235, 122836236, 122836284, 140750946, 141766109,
  142255262, 142255267, 142276102, 142294162, 142920829, 142920837, 150013530, 150013536,
  150013554, 150013556, 150454667, 150454670, 150454674, 150818804, 150818824, 150818832,
  152460891, 152460944, 152460956, 152460968, 153528609, 153528631, 153528635, 155559861,
  155559881, 155559882, 157678424, 157678426, 163717478, 180465696, 180465698, 180964491,
  182657199, 184337388, 620188030, 762703980, 902233070, 902739556, 904503234, 920903469,
  945431671, 951654756, 973464610, 1059211912, 1177596862, 1241674969, 1252287086,
  1443614482,
]);

const atGround = (tag) => tag === undefined || tag === 'no';
const samePoint = (a, b) => a.lat === b.lat && a.lon === b.lon;
const validPoint = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
  Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

/** Výstup neobsahuje názvy ani zastávkové body GTFS. Uzly jsou přímo v geometrii way. */
export function extractPlatforms(osm, ids = reviewed) {
  if (!Array.isArray(osm?.elements) || osm.remark) throw Error('Vstup není úplná odpověď Overpass out geom.');
  const entries = new Map(), seen = new Set();
  for (const { type, id, tags = {}, nodes, geometry } of osm.elements) {
    if (type !== 'way' || !ids.has(id)) continue;
    if (seen.has(id)) throw Error(`Duplicitní nástupiště w${id} ve snímku OSM.`);
    seen.add(id);
    if (tags.tram !== 'yes' || !atGround(tags.bridge) || !atGround(tags.tunnel) ||
        tags.location === 'underground' || tags.indoor === 'yes' ||
        (tags.layer !== undefined && !/^0$/.test(tags.layer)) ||
        !(tags.railway === 'platform' || tags.highway === 'platform' || tags.public_transport === 'platform')) continue;
    if (!Array.isArray(geometry) || geometry.length < 2 || !geometry.every(validPoint) ||
        (nodes !== undefined && (!Array.isArray(nodes) || nodes.length !== geometry.length))) {
      throw Error(`Nástupišti w${id} chybí úplná geometrie out geom.`);
    }
    const endsMeet = samePoint(geometry[0], geometry.at(-1));
    const closed = nodes ? nodes[0] === nodes.at(-1) : endsMeet;
    if (closed && (!endsMeet || geometry.length < 4)) throw Error(`Neplatný uzavřený obrys nástupiště w${id}.`);
    if (tags.area === 'yes' && !closed) continue;
    const points = closed ? geometry.slice(0, -1) : geometry;
    const p = points.flatMap(({ lat, lon }) => toLocal(lat, lon).map(v => +v.toFixed(2)));
    if (new Set(points.map((_, i) => p.slice(i * 2, i * 2 + 2).join(','))).size < (closed ? 3 : 2)) {
      throw Error(`Degenerovaná geometrie nástupiště w${id}.`);
    }
    const width = Number(tags.width?.replace(',', '.').replace(/\s*m$/, ''));
    const rec = { id, p, area: closed && tags.area !== 'no', tactile: tags.tactile_paving === 'yes' };
    if (['asphalt', 'sett', 'paving_stones'].includes(tags.surface)) rec.surface = tags.surface;
    if (Number.isFinite(width) && width > 0) rec.width = width;
    entries.set(id, rec);
  }
  return [...entries.values()].sort((a, b) => a.id - b.id);
}

export function platformDataset(osm, ids = reviewed) {
  const snapshot = osm?.snapshot;
  if (snapshot !== PLATFORM_SNAPSHOT) {
    throw Error(`Vstup musí být historický snímek nástupišť k ${PLATFORM_SNAPSHOT} (tools/fetch-osm-platforms.mjs).`);
  }
  const entries = extractPlatforms(osm, ids);
  const extracted = new Set(entries.map(({ id }) => id));
  const missing = [...ids].filter(id => !extracted.has(id)).sort((a, b) => a - b);
  if (missing.length) {
    throw Error(`Ve snímku OSM chybí nebo nevyhovují ověřená nástupiště: ${missing.map(id => 'w' + id).join(', ')}. Viz docs/visuals/nastupni-hrany.md.`);
  }
  const source = '© OpenStreetMap contributors, ODbL 1.0 / Overpass API';
  return { source, snapshot, entries };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [input = 'data-raw/osm-platforms.json', out = 'src/data/tram-platforms.json'] = process.argv.slice(2);
  const osm = JSON.parse(readFileSync(input, 'utf8'));
  const { source, snapshot, entries } = platformDataset(osm);
  writeFileSync(out, `{\n  "source": ${JSON.stringify(source)},\n  "snapshot": ${JSON.stringify(snapshot)},\n  "entries": [\n${entries.map(e => '    ' + JSON.stringify(e)).join(',\n')}\n  ]\n}\n`);
}
