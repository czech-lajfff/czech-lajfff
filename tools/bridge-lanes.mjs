// Počty pruhů pro stavbu mostů před načtením silničního grafu. Po změně dat: node tools/bridge-lanes.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeBase } from '../src/data/worldCodec.mjs';
import { readRoads } from './lib/road-files.mjs';

const { bridges } = decodeBase(readFileSync('public/data/world/base.bin'));
const { ways } = readRoads();
const counts = new Map(Array.from(ways.id, (id, i) => [id, ways.lanes[i]]));
const groups = {};
for (const r of bridges) {
  const count = counts.get(r.id);
  if (r.bridge && !r.tunnel && r.w >= 6 && count) (groups[count] ??= []).push(r.id);
}
writeFileSync('src/data/bridgeLanes.json', JSON.stringify(groups, null, 2) + '\n');
