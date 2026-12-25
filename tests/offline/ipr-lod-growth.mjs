import { readFileSync } from 'node:fs';
import { expect } from 'vitest';

export const IPR_LOD_SLACK = { vertices: 512, indices: 768 };
const reserves = JSON.parse(readFileSync('src/data/iprLodReserve.json', 'utf8'));
const size = g => ({ vertices: g.position.length / 3, indices: g.index.length });

/** Přírůstek LOD1 s IPR proti OSM: vejde se do tabulky rezerv a tabulka zbytečně nedrží paměť. */
export function checkLodGrowth(file, original, replacement) {
  const [vertices, indices] = reserves[file], before = size(original), after = size(replacement);
  const growth = { vertices: after.vertices - before.vertices, indices: after.indices - before.indices };
  if (process.env.IPR_LOD_RESERVE_ALL) console.log(`BATCH ${file} přírůstek ${growth.vertices}/${growth.indices}`);
  expect(growth.vertices, 'vrcholy').toBeLessThanOrEqual(vertices);
  expect(growth.indices, 'indexy').toBeLessThanOrEqual(indices);
  expect(vertices - growth.vertices, 'rezerva vrcholů').toBeLessThanOrEqual(IPR_LOD_SLACK.vertices);
  expect(indices - growth.indices, 'rezerva indexů').toBeLessThanOrEqual(IPR_LOD_SLACK.indices);
}
