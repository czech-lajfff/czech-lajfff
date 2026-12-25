// Původní kamery #596 pro dávku 5. Přístup do obou recepcí kontroluje klarov-doors.mjs.
import { readFileSync } from 'node:fs';
import { tileFile } from '../../src/data/worldCodec.mjs';
import { batch } from '../../tools/ipr-3d/candidates/p1-mala.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

if (!process.argv.some(a => a.startsWith('--mode='))) {
  const registry = JSON.parse(readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url), 'utf8'));
  if (!registry[tileFile(...batch.tile)]) process.argv.push('--mode=main');
}

await checkIprBuildingBatch({
  label: 'p1-mala',
  tile: batch.tile,
  previous: [{ tile: [-3, -1], ridge: [-1383.9, 42.7, -135.7] }],
  views: [
    ['ulice', [-784, null, -423], [-755, 21, -406]],
    ['rada', [-788, 34, -425], [-752, 25, -404]],
    ['strechy', [-725, 67, -434], [-755, 21, -408]],
  ],
  ridges: iprRidges['-2,-1'],
  walkViewport: { width: 800, height: 480 },
  routes: [
    [[-781.9, -424.3], [-774, -414.25], [-762, -399], [-753, -387.55]],
    [[-735, -495.2], [-726, -504.8]],
  ],
  entrances: [{ osm: 310452644, type: 'restaurant' }],
});
