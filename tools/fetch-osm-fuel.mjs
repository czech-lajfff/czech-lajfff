// Malý samostatný výřez čerpacích stanic a střech v jejich okolí z historického Overpassu.
// Použití: node tools/fetch-osm-fuel.mjs [south west north east] [--out=data-raw/osm-fuel.json]
// Výsledek: { snapshot, elements }. Data © přispěvatelé OpenStreetMap, ODbL 1.0.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { completeResult } from './lib/overpass.mjs';
import { BBOX } from './lib/proj.mjs';
import { FUEL_SNAPSHOT } from './lib/fuelSnapshot.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? 'data-raw/osm-fuel.json';
const bb = (args.length >= 4 ? args.slice(0, 4).map(Number) : [BBOX.south, BBOX.west, BBOX.north, BBOX.east]).join(',');
const query = `[out:json][timeout:90][date:"${FUEL_SNAPSHOT}"];
nwr["amenity"="fuel"](${bb})->.stations;
(
  .stations;
  wr["building"="roof"](around.stations:100);
  wr["man_made"="canopy"](around.stations:100);
);
out geom;`;

let json;
for (const url of [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]) {
  try {
    const res = await fetch(url, {
      method: 'POST', signal: AbortSignal.timeout(105_000),
      headers: { 'User-Agent': 'prague-life-dev/0.1', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = completeResult(await res.json());
    const baseTime = Date.parse(result.osm3s?.timestamp_osm_base);
    if (!Number.isFinite(baseTime) || baseTime < Date.parse(FUEL_SNAPSHOT)) {
      throw new Error('Zrcadlo ještě nemá požadovaný snímek OSM');
    }
    json = result;
    break;
  } catch (e) {
    console.warn(`  [${new URL(url).hostname}] ${e.message}`);
  }
}
if (!json) throw new Error(`Overpass neposkytl snímek ${FUEL_SNAPSHOT}`);

const KEEP = ['amenity', 'building', 'building:part', 'man_made', 'type', 'location', 'tunnel',
  'height', 'min_height', 'building:levels', 'building:min_level', 'roof:levels'];
const elements = json.elements.map((e) => ({
  type: e.type, id: e.id,
  tags: Object.fromEntries(KEEP.filter((k) => e.tags?.[k] !== undefined).map((k) => [k, e.tags[k]])),
  ...(e.type === 'node' && { lat: e.lat, lon: e.lon }),
  ...(e.geometry && { geometry: e.geometry }),
  ...(e.members && { members: e.members.filter((m) => m.type === 'way' && m.geometry)
    .map(({ type, ref, role, geometry }) => ({ type, ref, role, geometry })) }),
})).sort((a, b) => a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id);

await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ snapshot: FUEL_SNAPSHOT, elements }));
console.log(`[osm-fuel] ${FUEL_SNAPSHOT}: ${elements.length} prvků → ${out}`);
