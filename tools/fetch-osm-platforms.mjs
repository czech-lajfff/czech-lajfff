// Doplněk uloženého snímku světa: tramvajová nástupiště z Overpass API, stav k 1. 12. 2026.
// Použití: node tools/fetch-osm-platforms.mjs → data-raw/osm-platforms.json
// Data © přispěvatelé OpenStreetMap, ODbL 1.0.
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { completeResult } from './lib/overpass.mjs';
import { BBOX } from './lib/proj.mjs';

export const PLATFORM_SNAPSHOT = '2026-12-01T00:00:00Z';

// Jen zrcadla s historickými daty (attic); bez náhradního dotazu na aktuální OSM.
const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const bb = [BBOX.south, BBOX.west, BBOX.north, BBOX.east].join(',');
const query = `[out:json][timeout:60][date:"${PLATFORM_SNAPSHOT}"];
(
  nw["public_transport"="platform"]["tram"="yes"](${bb});
  nw["railway"="platform"]["tram"="yes"](${bb});
  nw["highway"="platform"]["tram"="yes"](${bb});
);
out geom qt;`;

const KEEP = ['public_transport', 'railway', 'highway', 'tram', 'area', 'tactile_paving',
  'surface', 'width', 'bridge', 'tunnel', 'location', 'indoor', 'layer'];

export async function fetchPlatforms() {
  let json;
  for (const [i, url] of MIRRORS.entries()) {
    if (i > 0) await sleep(4000);
    try {
      const res = await fetch(url, {
        method: 'POST', signal: AbortSignal.timeout(70_000),
        headers: { 'User-Agent': 'osm-extract/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      json = completeResult(await res.json());
      // Zpožděné zrcadlo ještě nemusí požadovaný historický stav znát.
      if (!(Date.parse(json.osm3s?.timestamp_osm_base) >= Date.parse(PLATFORM_SNAPSHOT))) {
        throw new Error('databáze nedosahuje požadovaného data snímku');
      }
      if (!json.elements.length) throw new Error('prázdný výřez');
      break;
    } catch (e) {
      json = undefined;
      console.warn(`  [${new URL(url).hostname}] ${e.cause?.message ?? e.message}`);
    }
  }
  if (!json) throw new Error(`Overpass: historický snímek ${PLATFORM_SNAPSHOT} se nepodařilo stáhnout.`);

  const elements = json.elements.map(({ type, id, lat, lon, nodes, geometry, tags }) => ({
    type, id, lat, lon, nodes, geometry,
    tags: Object.fromEntries(KEEP.filter(k => tags?.[k] !== undefined).map(k => [k, tags[k]])),
  })).sort((a, b) => a.type.localeCompare(b.type) || a.id - b.id);
  return { snapshot: PLATFORM_SNAPSHOT, elements };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const snapshot = await fetchPlatforms();
  await mkdir('data-raw', { recursive: true });
  await writeFile('data-raw/osm-platforms.json', JSON.stringify(snapshot) + '\n');
  console.log(`[osm-platforms] ${snapshot.elements.length} prvků k ${snapshot.snapshot}`);
}
