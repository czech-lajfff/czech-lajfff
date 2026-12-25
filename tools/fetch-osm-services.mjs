// Nezávislý snímek služeb; nepoužívá ani nemění mezipaměť dlaždic světa.
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { BBOX } from './lib/proj.mjs';
import { completeResult } from './lib/overpass.mjs';

const bb = [BBOX.south, BBOX.west, BBOX.north, BBOX.east].join(',');
const query = `[out:json][timeout:60];
(
 nwr[amenity~"^(hospital|fire_station|police|ambulance_station)$"](${bb});
 nwr[healthcare=hospital](${bb});
 nwr[emergency~"^(ambulance_station|emergency_ward_entrance)$"](${bb});
)->.sites;
way(r.sites)->.parts;
node.sites->.points; way(around.points:25)[building]->.buildings;
(node(w.sites)[entrance]; node(w.parts)[entrance]; node(w.buildings)[entrance]; node(around.points:30)[barrier=gate];)->.doors;
(.sites;.parts;.doors;.buildings;); out geom;`;
let snapshot;
for (const host of ['overpass-api.de', 'overpass.private.coffee', 'maps.mail.ru/osm/tools/overpass']) {
  try {
    const res = await fetch(`https://${host}/api/interpreter?${new URLSearchParams({ data: query })}`, {
      signal: AbortSignal.timeout(75000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    snapshot = completeResult(await res.json());
    break;
  } catch (e) { console.warn(host, e.cause?.message ?? e.message); }
}
if (!snapshot) throw new Error('Overpass nedostupný; předchozí snímek zůstává beze změny.');
await mkdir('data-raw', { recursive: true });
await writeFile('data-raw/services.json.tmp', JSON.stringify(snapshot));
await rename('data-raw/services.json.tmp', 'data-raw/services.json');
