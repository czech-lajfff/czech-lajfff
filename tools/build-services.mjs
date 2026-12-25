// Spouští vite-node: používáme stejný kodek i přichycení k sjízdné síti jako navigace hry.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { RoadGraph } from '../src/roads/RoadGraph.ts';
import { readRoads } from './lib/road-files.mjs';
import { buildServices } from './lib/services.mjs';

const opt = (k, def) => process.argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3) ?? def;
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const roads = new RoadGraph(readRoads(opt('roads', 'public/data/roads.bin')));
const data = buildServices(await json(opt('raw', 'data-raw/services.json')), await json(opt('fixes', 'tools/data/services.json')), roads);
const out = opt('out', 'public/data/services.json');
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(data) + '\n');
for (const kind of ['hospital', 'ambulance', 'fire', 'police'])
  console.log(kind + ':', data.sites.filter(p => p.kind === kind).length);
