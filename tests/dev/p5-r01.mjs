// A/B R01 přes sdílenou kontrolu dávek IPR 3D.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tiles = [
  { tile: [-3, 2], center: [-1250, 1250], crossing: [-1254.08, 1500], entrance: { osm: 330642987, type: 'restaurant' } },
  { tile: [-4, 2], center: [-1750, 1250], crossing: [-1704.30, 1500], entrance: { osm: 3633828328, type: 'cafe' } },
  { tile: [-3, 3], center: [-1250, 1750], crossing: [-1254.08, 1500], entrance: { osm: 282741157, type: 'restaurant' } },
  { tile: [-4, 3], center: [-1750, 1750], crossing: [-1704.30, 1500], entrance: { osm: 13003765001, type: 'cafe' } },
];
const get = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const root = resolve(get('out-root') ?? 'test-results/p5-r01');
mkdirSync(root, { recursive: true });
const forwarded = process.argv.slice(2).filter(arg => !/^--(?:out|out-root|srovnat)=/.test(arg));

for (const { tile, center: [x, z], crossing: [cx, cz], entrance } of tiles) {
  const key = `${tile[0]}_${tile[1]}`;
  const out = resolve(root, `t_${key}`);
  mkdirSync(out, { recursive: true });
  const args = [...forwarded, `--out=${out}`];
  if (!args.some(arg => arg.startsWith('--mode=') && arg.endsWith('main'))) {
    args.push(`--srovnat=${resolve(out, 'main.json')}`);
  }
  process.argv = [process.argv[0], process.argv[1], ...args];
  const views = [
    ['den', [x - 26, null, z - 24], [x, 18, z]],
    ['strechy', [x, 72, z - 36], [x, 12, z]],
    ['dalky', [x - 155, 110, z - 145], [x, 18, z]],
    ['letadlo', [x, 320, z], [x, 0, z]],
    ['hranice', [cx - 24, null, cz - 8], [cx + 6, 14, cz + 4]],
  ];
  const start = [cx, cz - 7];
  const end = [cx, cz + 7];
  await checkIprBuildingBatch({
    label: `p5-r01-${key}`, tile, previous: [], views,
    routes: [[start, end]],
    entrances: [entrance],
  });
}
