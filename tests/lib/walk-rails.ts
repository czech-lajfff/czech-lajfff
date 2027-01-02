// Výpočet stojících dílů zábradlí lávek, sdílí ho generátor (tools/build-walk-rails.ts) i test.
import type { Bridges } from '../../src/world/Bridges';
import type { Terrain } from '../../src/world/Terrain';
import { walkRailKeys } from '../../src/world/walkRailData';
import { walkRailRuns } from '../../src/world/walkRailGuards';

export const walkRailSupport = (bridges: Bridges, terrain: Terrain) =>
  (x: number, z: number, maxY: number) => Math.max(terrain.heightAt(x, z), bridges.deckAt(x, z, maxY) ?? -Infinity);

/** Obsah src/data/walkRails.json. */
export function walkRailFile(bridges: Bridges, terrain: Terrain): string {
  const keys = walkRailKeys(bridges.walkRails);
  const rows = walkRailRuns(bridges.walkRails, walkRailSupport(bridges, terrain))
    .flatMap((runs, i) => runs.length ? [`${JSON.stringify(keys[i])}:${JSON.stringify(runs)}`] : []);
  return `{"generatedBy":"npm run data:walkrails (tools/build-walk-rails.ts), neupravovat ručně",
"license":"ODbL 1.0, © přispěvatelé OpenStreetMap; výběr dílů používá i výškopis ČÚZK DMR 5G, výšky v souboru nejsou",
"runs":{
${rows.join(',\n')}
}}
`;
}
