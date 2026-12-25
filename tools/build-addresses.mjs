// Samostatná vrstva ODbL: nepřepisuje dlaždice světa ani nedoplňuje chybějící čísla.
import { readFile, writeFile } from 'node:fs/promises';
import { polygonsOf } from './lib/outline.mjs';
import { centroid } from './lib/buildingParts.mjs';
import { round1 } from './lib/proj.mjs';

const [input = 'data-raw/osm.json', output = 'public/data/addresses.json'] = process.argv.slice(2);
const { elements } = JSON.parse(await readFile(input, 'utf8'));
// API map vrací u ways odkazy na uzly, Overpass už rozbalenou geometrii.
const nodes = new Map(elements.filter(el => el.type === 'node').map(el => [el.id, el]));
const addresses = [];
for (const el of elements) {
  const tags = el.tags ?? {};
  const street = tags['addr:street']?.trim(), number = tags['addr:housenumber']?.trim();
  if (!street || !number || !tags.building || tags.building === 'no') continue;
  if (el.type === 'way' && !el.geometry && el.nodes?.every(id => nodes.has(id)))
    el.geometry = el.nodes.map(id => nodes.get(id));
  const polygon = polygonsOf(el)[0];
  if (!polygon) continue;
  const [x, z] = centroid(polygon.outer).map(round1);
  addresses.push({ id: el.type + '/' + el.id, street, number, x, z });
}
addresses.sort((a, b) => a.id < b.id ? -1 : Number(a.id > b.id));
await writeFile(output, JSON.stringify(addresses) + '\n');
console.log('Adresované budovy:', addresses.length);
