// Přepočte v public/data/services.json jen vjezdy na silniční graf, místa a dveře nechá. Hodí se po přestavbě roads.bin bez nového snímku OSM.
// Spuštění: npx vite-node tools/rebind-services.mjs [--roads=public/data/roads.bin] [--out=public/data/services.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { RoadGraph } from '../src/roads/RoadGraph.ts';
import { readRoads } from './lib/road-files.mjs';
import { toLocal } from './lib/proj.mjs';

const opt = (k, def) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? def;
const file = 'public/data/services.json', graph = new RoadGraph(readRoads(opt('roads', 'public/data/roads.bin')));
const data = JSON.parse(readFileSync(file, 'utf8')), fixes = JSON.parse(readFileSync('tools/data/services.json', 'utf8'));
let edges = 0;
for (const site of data.sites) {
  // stejné vodítko jako v lib/services.mjs: ručně doložený bod na silnici, jinak dveře
  const road = fixes[site.id]?.road, [x, z] = road ? toLocal(...road) : site.door, pos = graph.nearest(x, z, 'car', 300);
  if (!pos) throw new Error(`${site.id}: bez silničního napojení do 300 m`);
  const far = Math.hypot(pos.x - site.drive.x, pos.z - site.drive.z);
  if (far > 0.05) console.log(`${site.id}: vjezd se posunul o ${far.toFixed(1)} m`);
  if (pos.edge !== site.drive.edge) edges++;
  site.drive = { edge: pos.edge, s: pos.s, x: pos.x, z: pos.z };
}
writeFileSync(opt('out', file), JSON.stringify(data) + '\n');
console.log(`Služeb ${data.sites.length}, změněných indexů hran ${edges}.`);
