// Domy, jejichž stěna má v dálce přednost před vyšším sousedem v téže rovině: npx vite-node tools/build-shared-walls.ts
// Doplňuje dosavadní seznam; pouštět opakovaně, dokud nevypíše „změněno 0“. Od začátku: nejdřív do souboru zapsat { "front": {} }.
import { writeFileSync } from 'node:fs';
import before from '../src/data/sharedWalls.json';
import { changedOwners, sharedWallTiles } from '../tests/lib/shared-walls';

const front: Record<string, number> = { ...before.front };
let added = 0;
for (const { near, far } of sharedWallTiles()) for (const [near1, far1] of changedOwners(near, far)) {
  if ((front[near1] ?? 0) > (front[far1] ?? 0)) continue;
  front[near1] = (front[far1] ?? 0) + 1;
  added++;
}
writeFileSync(new URL('../src/data/sharedWalls.json', import.meta.url), `${JSON.stringify({ front })}\n`);
console.log(`změněno ${added}, celkem ${Object.keys(front).length} domů`);
