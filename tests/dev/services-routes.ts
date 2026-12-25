// Offline akceptace #188: 100 reprodukovatelných výchozích míst na sjízdné síti.
import { readFileSync } from 'node:fs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import type { ServicesData } from '../../src/data/services';
import { readRoads } from '../../tools/lib/road-files.mjs';

const graph = new RoadGraph(readRoads());
const data: ServicesData = JSON.parse(readFileSync('public/data/services.json', 'utf8'));
let seed = 188;
const misses = new Map<string, number>();
for (let i = 0; i < 100; i++) {
  let start;
  do {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const n = seed % graph.nodeCount;
    start = graph.nearest(graph.d.nodes.x[n], graph.d.nodes.z[n], 'car', 1);
  } while (!start);
  for (const { id, drive } of data.sites) {
    if (!graph.routeXZ(start.x, start.z, drive.x, drive.z, 'car'))
      misses.set(id, (misses.get(id) ?? 0) + 1);
  }
}
console.log('Kontrola tras:', 100 * data.sites.length, 'tras; nedostupné:', Object.fromEntries(misses));
if (misses.size) process.exitCode = 1;
