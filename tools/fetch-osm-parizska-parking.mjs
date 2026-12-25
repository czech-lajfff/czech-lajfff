// Jediný malý historický dotaz pro samostatně mapované parkovací pásy Pařížské (ODbL).
// Výstup je surový vstup pro offline build-world, nikdy se necommituje.
import { dirname } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { completeResult } from './lib/overpass.mjs';
import { PARIZSKA_BANDS, PARIZSKA_DATE } from './lib/parizskaParking.mjs';

const [out = 'data-raw/osm-parizska-parking.json', endpoint = 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'] = process.argv.slice(2);
const ids = PARIZSKA_BANDS.map(b => b.id);
const data = `[out:json][timeout:25][date:"${PARIZSKA_DATE}"];way(id:${ids.join(',')});out meta geom;`;
const url = new URL(endpoint);
url.searchParams.set('data', data);
const response = await fetch(url, { headers: { 'User-Agent': 'osm-snapshot-fetch/1.0' }, signal: AbortSignal.timeout(45_000) });
if (!response.ok) throw new Error(`Overpass: HTTP ${response.status}`);
const { elements } = completeResult(await response.json());
if (ids.some(id => !elements.some(el => el.id === id && el.geometry?.length >= 4))) {
  throw new Error('V historické odpovědi chybí obrys parkovacího pásu Pařížské.');
}
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ date: PARIZSKA_DATE, elements: elements.sort((a, b) => a.id - b.id) }) + '\n');
console.log(`Zapsáno ${elements.length} pásů k ${PARIZSKA_DATE}: ${out}`);
