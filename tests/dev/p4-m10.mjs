// A/B kontrola oddílu p4-10 přes sdílenou knihovnu IPR; --mode= a --no-multidraw přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const specs = [
  {
    tile: [5, 9], center: [2750, 4750], edge: [2540, 4500],
    route: [[2537, 4480], [2540, 4500], [2550, 4520]],
    entrances: [348092932, 578168204, 8960876175, 13970697278].map(osm => ({ osm, type: 'restaurant' })),
  },
  {
    tile: [3, 10], center: [1750, 5250], edge: [1993, 5008],
    route: [[1993.1, 5014.3], [1989.2, 4999.7]],
    entrances: [1073633221, 3281003786, 9891803679].map((osm, i) => ({ osm, type: ['restaurant', 'cafe', 'fast_food'][i] })),
  },
  {
    tile: [7, 8], center: [3750, 4250], edge: [3958, 4490],
    route: [[3953, 4485], [3958, 4500], [3964.1, 4508.6]],
  },
  {
    tile: [8, 7], center: [4250, 3750], edge: [4463, 3510],
    route: [[4459.7, 3516.3], [4462.8, 3499.2]],
  },
];

const value = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const mode = value('mode') ?? 'davka';
const outRoot = value('out') ?? 'test-results/p4-m10';
const wanted = value('tile');
const selected = wanted ? specs.filter(s => s.tile.join('/') === wanted) : specs;
if (!selected.length) throw new Error(`Neznámá dlaždice --tile=${wanted}.`);
const original = process.argv.filter(arg => !arg.startsWith('--out=') && !arg.startsWith('--srovnat=') && !arg.startsWith('--tile='));

for (const spec of selected) {
  const [x, z] = spec.tile, [cx, cz] = spec.center, [ex, ez] = spec.edge;
  const label = `${x}_${z}`;
  process.argv = [...original, `--out=${outRoot}/${mode}-${label}`];
  if (mode !== 'main') process.argv.push(`--srovnat=${outRoot}/main-${label}/main.json`);
  const views = [
    ['den', [cx, null, cz], [cx + 25, 20, cz]],
    ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
    ['dalky', [cx - 500, 180, cz], [cx, 20, cz]],
    ['letadlo', [cx, 320, cz], [cx, 0, cz]],
    ['hranice', [ex, null, ez], [ex, 18, ez + (x === 3 ? -25 : 25)]],
  ];
  await checkIprBuildingBatch({
    label: `p4-m10-${label}`, tile: spec.tile, previous: [], views,
    routes: [spec.route], entrances: spec.entrances,
  });
}
