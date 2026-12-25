// Převod veřejných sportovišť s OSM kotvami z WGS84 na lokální metry.
// Nezasahuje do vydaných dlaždic; samostatnou vrstvu lze obnovit bez přestavby světa.
import { readFile, writeFile } from 'node:fs/promises';
import { toLocal, round1, BBOX } from './lib/proj.mjs';

const SOURCE = 'tools/data/outdoor-fitness-sites.json';
const OUTPUT = 'public/data/outdoor-fitness.json';
const KINDS = new Set(['pullupBars', 'parallelBars', 'fitnessBench']);
const data = JSON.parse(await readFile(SOURCE, 'utf8'));
if (data.snapshot !== '2026-12-18' || !Array.isArray(data.places)) throw new Error('Neplatný výřez venkovních posiloven.');

const places = data.places.map((p) => {
  if (!['node', 'way', 'relation'].includes(p.osmType) || !Number.isSafeInteger(p.osmId) ||
      !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !Number.isFinite(p.heading) ||
      !Array.isArray(p.equipment) || !p.equipment.length || p.equipment.some((k) => !KINDS.has(k)))
    throw new Error(`Neplatný záznam sportoviště ${JSON.stringify(p.osmId)}.`);
  if (p.lat < BBOX.south || p.lat > BBOX.north || p.lon < BBOX.west || p.lon > BBOX.east)
    throw new Error(`Sportoviště ${p.osmType}/${p.osmId} leží mimo herní výřez.`);
  const [x, z] = toLocal(p.lat, p.lon);
  return {
    id: `${p.osmType}/${p.osmId}`,
    x: round1(x), z: round1(z), heading: p.heading,
    equipment: [...new Set(p.equipment)],
  };
}).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

const output = { version: 1, source: 'OpenStreetMap + veřejné přehledy sportovišť', snapshot: data.snapshot, places };
await writeFile(OUTPUT, `${JSON.stringify(output, null, 2)}\n`);
console.log(`[outdoor-fitness] ${places.length} míst, ${places.reduce((n, p) => n + p.equipment.length, 0)} zařízení → ${OUTPUT}`);
